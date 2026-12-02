'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Search,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import type {
  PrivacyExceptionItem,
  PrivacyExceptionRule,
  PrivacySettingKey,
  PrivacyVisibility,
  PublicUserSummary,
  UserBlockItem,
  UserProfile,
} from '@/contracts';
import {
  deletePrivacyExceptionApi,
  fetchPrivacyPreviewApi,
  listPrivacyExceptionsApi,
  searchUsersApi,
  updateMyProfile,
  upsertPrivacyExceptionApi,
} from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { UserAvatar } from '@/components/common/UserAvatar';

interface PrivacySettingsTabProps {
  profile: UserProfile | null;
  blockedUsers: UserBlockItem[];
  onProfileUpdated: (profile: UserProfile) => void;
  onUnblockUser?: (userId: string) => Promise<void>;
}

const SETTING_KEYS: PrivacySettingKey[] = [
  'avatar',
  'bio',
  'birth_date',
  'last_seen',
  'online',
  'search',
  'first_message',
  'group_invite',
  'shared_groups',
  'profile_posts',
  'calls',
];

export function PrivacySettingsTab({
  profile,
  blockedUsers,
  onProfileUpdated,
  onUnblockUser,
}: PrivacySettingsTabProps) {
  const { locale, t } = useI18n();

  const [rules, setRules] = useState<Record<PrivacySettingKey, PrivacyVisibility>>({
    avatar: profile?.avatarVisibility ?? 'everyone',
    bio: profile?.bioVisibility ?? 'everyone',
    birth_date: profile?.birthDateVisibility ?? 'contacts',
    last_seen: profile?.lastSeenVisibility ?? 'everyone',
    online: profile?.onlineVisibility ?? 'everyone',
    search: profile?.searchVisibility ?? (profile?.discoverableByUsername === false ? 'nobody' : 'everyone'),
    first_message: profile?.firstMessageVisibility ?? 'everyone',
    group_invite: profile?.groupInviteVisibility ?? 'everyone',
    shared_groups: profile?.sharedGroupsVisibility ?? 'everyone',
    profile_posts: profile?.profilePostsVisibility ?? 'everyone',
    calls: profile?.callVisibility ?? 'everyone',
  });

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const [exceptions, setExceptions] = useState<PrivacyExceptionItem[]>([]);
  const [excSetting, setExcSetting] = useState<PrivacySettingKey>('avatar');
  const [excRule, setExcRule] = useState<PrivacyExceptionRule>('never_allow');
  const [excQuery, setExcQuery] = useState('');
  const [excResults, setExcResults] = useState<PublicUserSummary[]>([]);

  const [previewQuery, setPreviewQuery] = useState('');
  const [previewCandidates, setPreviewCandidates] = useState<PublicUserSummary[]>([]);
  const [previewTarget, setPreviewTarget] = useState<PublicUserSummary | null>(null);
  const [previewResult, setPreviewResult] = useState<PublicUserSummary | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listPrivacyExceptionsApi().then((res) => {
      if (!cancelled && res.ok) {
        setExceptions(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const cleaned = excQuery.trim().replace(/^@+/, '');
    if (cleaned.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchUsersApi(cleaned, 6, controller.signal);
        if (res.ok) setExcResults(res.data);
      } catch {
        // Ignore abort
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [excQuery]);

  useEffect(() => {
    const cleaned = previewQuery.trim().replace(/^@+/, '');
    if (cleaned.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchUsersApi(cleaned, 6, controller.signal);
        if (res.ok) setPreviewCandidates(res.data);
      } catch {
        // Ignore abort
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [previewQuery]);

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const res = await updateMyProfile({
        avatarVisibility: rules.avatar,
        bioVisibility: rules.bio,
        birthDateVisibility: rules.birth_date,
        lastSeenVisibility: rules.last_seen,
        onlineVisibility: rules.online,
        searchVisibility: rules.search,
        discoverableByUsername: rules.search !== 'nobody',
        firstMessageVisibility: rules.first_message,
        groupInviteVisibility: rules.group_invite,
        sharedGroupsVisibility: rules.shared_groups,
        profilePostsVisibility: rules.profile_posts,
        callVisibility: rules.calls,
      });
      if (!res.ok) {
        setSaveError(translateApiError(locale, res.error.code, res.error.message));
        return;
      }
      onProfileUpdated(res.data);
      setSaveSuccess(t.settings.privacyUpdated);
      if (previewTarget) {
        const pRes = await fetchPrivacyPreviewApi(previewTarget.id);
        if (pRes.ok) setPreviewResult(pRes.data);
      }
    } catch {
      setSaveError(t.apiErrors.fallback);
    } finally {
      setSaving(false);
    }
  };

  const handleAddException = async (targetUser: PublicUserSummary) => {
    const res = await upsertPrivacyExceptionApi(excSetting, targetUser.id, excRule);
    if (res.ok) {
      setExceptions((prev) => [
        res.data,
        ...prev.filter(
          (x) =>
            !(x.settingKey === res.data.settingKey && x.targetUserId === res.data.targetUserId),
        ),
      ]);
      setExcQuery('');
      setExcResults([]);
    }
  };

  const handleDeleteException = async (item: PrivacyExceptionItem) => {
    const res = await deletePrivacyExceptionApi(item.settingKey, item.targetUserId);
    if (res.ok) {
      setExceptions((prev) =>
        prev.filter(
          (x) => !(x.settingKey === item.settingKey && x.targetUserId === item.targetUserId),
        ),
      );
    }
  };

  const handleRunPreview = async (viewer: PublicUserSummary) => {
    setPreviewTarget(viewer);
    setPreviewCandidates([]);
    setPreviewQuery(`@${viewer.username}`);
    setPreviewLoading(true);
    try {
      const res = await fetchPrivacyPreviewApi(viewer.id);
      if (res.ok) {
        setPreviewResult(res.data);
      }
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleSaveRules}
        className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5"
      >
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[var(--musey-accent)]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.privacy.title}
          </h3>
        </div>
        <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
          {t.privacy.subtitle}
        </p>

        {saveError ? (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        ) : null}
        {saveSuccess ? (
          <p
            role="status"
            className="mt-3 flex items-center gap-1.5 text-xs font-medium text-[var(--musey-teal)]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saveSuccess}</span>
          </p>
        ) : null}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {SETTING_KEYS.map((key) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--musey-text-primary)]">
                {t.privacy.settingsLabels[key]}
              </span>
              <select
                value={rules[key]}
                onChange={(e) =>
                  setRules((prev) => ({
                    ...prev,
                    [key]: e.target.value as PrivacyVisibility,
                  }))
                }
                className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs text-[var(--musey-text-primary)]"
              >
                <option value="everyone">{t.privacy.rules.everyone}</option>
                <option value="contacts">{t.privacy.rules.contacts}</option>
                <option value="nobody">{t.privacy.rules.nobody}</option>
              </select>
            </label>
          ))}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={saving || !profile}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
          >
            {saving ? t.settings.savingPrivacy : t.settings.savePrivacy}
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
          {t.privacy.exceptionsTitle}
        </h3>
        <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
          {t.privacy.exceptionsSubtitle}
        </p>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <select
            aria-label={t.privacy.selectSettingLabel}
            value={excSetting}
            onChange={(e) => setExcSetting(e.target.value as PrivacySettingKey)}
            className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs text-[var(--musey-text-primary)]"
          >
            {SETTING_KEYS.map((k) => (
              <option key={k} value={k}>
                {t.privacy.settingsLabels[k]}
              </option>
            ))}
          </select>

          <select
            aria-label={t.privacy.alwaysAllow}
            value={excRule}
            onChange={(e) => setExcRule(e.target.value as PrivacyExceptionRule)}
            className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs text-[var(--musey-text-primary)]"
          >
            <option value="always_allow">{t.privacy.alwaysAllow}</option>
            <option value="never_allow">{t.privacy.neverAllow}</option>
          </select>

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[var(--musey-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={excQuery}
              onChange={(e) => setExcQuery(e.target.value)}
              placeholder={t.privacy.searchUserPlaceholder}
              className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-3 pl-8 text-xs text-[var(--musey-text-primary)]"
            />
          </div>
        </div>

        {excQuery.trim().replace(/^@+/, '').length >= 2 && excResults.length > 0 ? (
          <ul className="mt-2 space-y-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-1.5">
            {excResults.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => void handleAddException(u)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--musey-bg-hover)]"
                >
                  <span className="truncate font-medium text-[var(--musey-text-primary)]">
                    {u.displayName}{' '}
                    <span className="font-mono text-[var(--musey-accent)]">
                      @{u.username}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--musey-accent)]">
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    {t.privacy.addExceptionBtn}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {exceptions.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--musey-text-muted)]">
            {t.privacy.noExceptions}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {exceptions.map((item) => (
              <li
                key={`${item.settingKey}-${item.targetUserId}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[var(--musey-text-primary)]">
                    {item.user?.displayName || item.targetUserId}{' '}
                    {item.user?.username ? (
                      <span className="font-mono text-[var(--musey-text-muted)]">
                        @{item.user.username}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[11px] text-[var(--musey-text-secondary)]">
                    {t.privacy.settingsLabels[item.settingKey]} ·{' '}
                    <span
                      className={
                        item.rule === 'always_allow'
                          ? 'font-semibold text-[var(--musey-teal)]'
                          : 'font-semibold text-[var(--musey-danger)]'
                      }
                    >
                      {item.rule === 'always_allow'
                        ? t.privacy.alwaysAllow
                        : t.privacy.neverAllow}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteException(item)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--musey-border-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--musey-danger)] hover:bg-[var(--musey-danger-soft)]"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>{t.privacy.removeExceptionBtn}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <details className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-[var(--musey-text-primary)]">
          <span className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-[var(--musey-teal)]" aria-hidden="true" />
            <span>
              {t.common.advancedOptions} · {t.privacy.previewTitle}
            </span>
          </span>
        </summary>
        <p className="mt-2 text-xs text-[var(--musey-text-secondary)]">
          {t.privacy.previewSubtitle}
        </p>

        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[var(--musey-text-muted)]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={previewQuery}
            onChange={(e) => setPreviewQuery(e.target.value)}
            placeholder={t.privacy.previewAsUserPlaceholder}
            className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-3 pl-8 text-xs text-[var(--musey-text-primary)]"
          />
        </div>

        {previewQuery.trim().replace(/^@+/, '').length >= 2 &&
        previewCandidates.length > 0 &&
        previewTarget?.username !== previewQuery.trim().replace(/^@+/, '') ? (
          <ul className="mt-2 space-y-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-1.5">
            {previewCandidates.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => void handleRunPreview(u)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--musey-bg-hover)]"
                >
                  <UserAvatar name={u.displayName} avatarUrl={u.avatarUrl} size="sm" />
                  <span className="truncate font-medium text-[var(--musey-text-primary)]">
                    {u.displayName}{' '}
                    <span className="font-mono text-[var(--musey-accent)]">
                      @{u.username}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {previewLoading ? (
          <p className="mt-3 text-xs text-[var(--musey-text-muted)]">{t.common.loading}</p>
        ) : previewResult ? (
          <div className="mt-4 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-4">
            <div className="flex items-center gap-3">
              <UserAvatar
                name={previewResult.displayName}
                avatarUrl={previewResult.avatarUrl}
                size="md"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--musey-text-primary)]">
                  {previewResult.displayName}
                </p>
                <p className="truncate font-mono text-xs text-[var(--musey-accent)]">
                  @{previewResult.username}
                </p>
              </div>
            </div>
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.privacy.settingsLabels.bio}
                </dt>
                <dd className="text-[var(--musey-text-primary)]">
                  {previewResult.bio || t.privacy.previewHiddenValue}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.privacy.settingsLabels.birth_date}
                </dt>
                <dd className="text-[var(--musey-text-primary)]">
                  {previewResult.birthDate || t.privacy.previewHiddenValue}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.privacy.settingsLabels.last_seen}
                </dt>
                <dd className="text-[var(--musey-text-primary)]">
                  {previewResult.lastSeenAt
                    ? new Date(previewResult.lastSeenAt).toLocaleString(locale)
                    : t.privacy.previewHiddenValue}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--musey-text-muted)]">
                  {t.privacy.settingsLabels.first_message}
                </dt>
                <dd className="text-[var(--musey-text-primary)]">
                  {previewResult.canWriteFirst
                    ? t.privacy.previewWriteAllowed
                    : t.privacy.previewWriteBlocked}
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
      </details>

      <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Ban className="h-4 w-4 text-[var(--musey-danger)]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.settings.blockedUsersTitle}
          </h3>
        </div>
        {blockedUsers.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--musey-text-muted)]">
            {t.settings.blockedUsersEmpty}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {blockedUsers.map((entry) => (
              <li
                key={entry.blockedUserId}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar
                    name={entry.user.displayName}
                    avatarUrl={entry.user.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--musey-text-primary)]">
                      {entry.user.displayName}
                    </p>
                    <p className="truncate font-mono text-[11px] text-[var(--musey-text-muted)]">
                      @{entry.user.username}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={unblockingId === entry.blockedUserId}
                  onClick={async () => {
                    if (!onUnblockUser) return;
                    setUnblockingId(entry.blockedUserId);
                    try {
                      await onUnblockUser(entry.blockedUserId);
                    } finally {
                      setUnblockingId(null);
                    }
                  }}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--musey-border-strong)] px-2.5 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
                >
                  <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.settings.unblockBtn}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

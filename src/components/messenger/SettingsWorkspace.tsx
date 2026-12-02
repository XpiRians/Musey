'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Globe,
  HardDrive,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatFileSize,
  type AppearanceSettingsDto,
  type AuthUserSummary,
  type Locale,
  type StorageQuotaStatsDto,
  type ThemePreference,
  type UserBlockItem,
  type UserProfile,
} from '@/contracts';
import type { ResolvedColorScheme } from '@/client/theme';
import {
  checkUsernameAvailabilityApi,
  deleteOwnAccountApi,
  deleteProfilePhotoApi,
  fetchStorageQuotaApi,
  removeAvatarApi,
  setProfilePhotoRoleApi,
  updateMyProfile,
  uploadAvatarApi,
  uploadProfileGalleryPhotoApi,
  type HealthResponseData,
} from '@/client/api-client';
import { formatText, getDictionary, translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AppearanceSettingsPanel } from './AppearanceSettingsPanel';
import { AvatarCropModal } from './AvatarCropModal';
import { PrivacySettingsTab } from './PrivacySettingsTab';
import type { SettingsTab } from './types';

interface SettingsWorkspaceProps {
  themePreference: ThemePreference;
  systemTheme: ResolvedColorScheme;
  onSelectTheme: (preference: ThemePreference) => void;
  appearance?: AppearanceSettingsDto;
  onUpdateAppearance?: (next: AppearanceSettingsDto) => void;
  initialTab?: SettingsTab;
  health: HealthResponseData | null;
  user: AuthUserSummary;
  profile: UserProfile | null;
  blockedUsers?: UserBlockItem[];
  onUnblockUser?: (userId: string) => Promise<void>;
  onAccountDeleted?: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onLogout: () => Promise<void>;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,32}$/;
const ALLOWED_AVATAR_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export function SettingsWorkspace({
  themePreference,
  systemTheme,
  onSelectTheme,
  appearance,
  onUpdateAppearance,
  initialTab = 'appearance',
  health,
  user,
  profile,
  blockedUsers = [],
  onUnblockUser,
  onAccountDeleted,
  onProfileUpdated,
  onLogout,
}: SettingsWorkspaceProps) {
  const { locale, t, setLocale } = useI18n();
  const resolvedInitialTab: SettingsTab =
    initialTab === 'platform' ? 'account' : initialTab;
  const [activeTab, setActiveTab] = useState<SettingsTab>(resolvedInitialTab);
  const [syncedInitialTab, setSyncedInitialTab] =
    useState<SettingsTab>(initialTab);
  if (syncedInitialTab !== initialTab) {
    setSyncedInitialTab(initialTab);
    setActiveTab(initialTab === 'platform' ? 'account' : initialTab);
  }
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const idPrefix = useId();
  const [storageQuota, setStorageQuota] = useState<StorageQuotaStatsDto | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [birthDate, setBirthDate] = useState(profile?.birthDate ?? '');
  const [birthDateShowYear, setBirthDateShowYear] = useState(
    profile?.birthDateShowYear ?? true,
  );
  const [showBioInProfile, setShowBioInProfile] = useState(
    profile?.showBioInProfile ?? true,
  );

  const [usernameCheck, setUsernameCheck] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken' | 'error';
    username?: string;
    message?: string;
  }>({ state: 'idle' });
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarSuccess, setAvatarSuccess] = useState<string | null>(null);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [cropUploadMode, setCropUploadMode] = useState<
    'primary' | 'gallery' | 'public_fallback'
  >('primary');

  const [languageStatus, setLanguageStatus] = useState<string | null>(null);
  const [languageError, setLanguageError] = useState<string | null>(null);

  const [loggingOut, setLoggingOut] = useState(false);

  const settingsTabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'appearance', label: t.settings.tabs.appearance },
    { id: 'privacy', label: t.settings.tabs.privacy },
    { id: 'account', label: t.settings.tabs.account },
  ];

  useEffect(() => {
    const trimmed = username.trim();
    if (
      !trimmed ||
      !profile ||
      trimmed.toLowerCase() === profile.username.toLowerCase() ||
      !USERNAME_PATTERN.test(trimmed)
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setUsernameCheck({ state: 'checking' });
      try {
        const res = await checkUsernameAvailabilityApi(
          trimmed,
          controller.signal,
        );
        if (!res.ok) {
          setUsernameCheck({
            state: 'error',
            message: translateApiError(
              locale,
              res.error.code,
              res.error.message,
            ),
          });
          return;
        }
        if (res.data.available) {
          setUsernameCheck({
            state: 'available',
            username: res.data.username,
          });
        } else {
          const isReserved = res.data.reason?.toLowerCase().includes('reserved');
          setUsernameCheck({
            state: 'taken',
            message: isReserved
              ? t.auth.validation.usernameReserved
              : t.auth.usernameTaken,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setUsernameCheck({ state: 'idle' });
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [username, profile, locale, t.auth.usernameTaken, t.auth.validation.usernameReserved]);

  useEffect(() => {
    if (activeTab !== 'account' && activeTab !== 'platform') return;
    let cancelled = false;
    void fetchStorageQuotaApi().then((res) => {
      if (!cancelled && res.ok) {
        setStorageQuota(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  const handleLanguageChange = async (nextLocale: Locale) => {
    setLocale(nextLocale);
    setLanguageStatus(null);
    setLanguageError(null);
    if (!profile) return;

    const nextDict = getDictionary(nextLocale);
    try {
      const res = await updateMyProfile({ preferredLocale: nextLocale });
      if (res.ok) {
        onProfileUpdated(res.data);
        setLanguageStatus(nextDict.settings.languageSaved);
      } else {
        setLanguageError(
          translateApiError(nextLocale, res.error.code, res.error.message),
        );
      }
    } catch {
      setLanguageError(nextDict.apiErrors.fallback);
    }
  };

  useEffect(() => {
    return () => {
      if (cropImageSrc) {
        URL.revokeObjectURL(cropImageSrc);
      }
    };
  }, [cropImageSrc]);

  const handleAvatarSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || avatarBusy) return;

    setAvatarError(null);
    setAvatarSuccess(null);

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setAvatarError(t.settings.avatarInvalidType);
      return;
    }

    if (file.size > MAX_AVATAR_BYTES * 5) {
      // Allow up to 10 MB source image for cropping; cropped 512px export stays << 2 MB
      setAvatarError(t.settings.avatarTooLarge);
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    setCropImageSrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return nextUrl;
    });
  };

  const handleCancelAvatarCrop = () => {
    if (avatarBusy) return;
    setCropImageSrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const handleSaveCroppedAvatar = async (croppedFile: File) => {
    if (avatarBusy) return;

    setAvatarError(null);
    setAvatarSuccess(null);

    if (croppedFile.size > MAX_AVATAR_BYTES) {
      setAvatarError(t.settings.avatarTooLarge);
      return;
    }

    setAvatarBusy(true);
    try {
      const res =
        cropUploadMode === 'primary'
          ? await uploadAvatarApi(croppedFile)
          : await uploadProfileGalleryPhotoApi(croppedFile, cropUploadMode);
      if (!res.ok) {
        setAvatarError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      onProfileUpdated(res.data);
      setAvatarSuccess(t.settings.avatarUpdated);
      setCropImageSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    } catch {
      setAvatarError(t.apiErrors.fallback);
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (avatarBusy || !profile?.avatarUrl) return;
    setAvatarError(null);
    setAvatarSuccess(null);
    setAvatarBusy(true);
    try {
      const res = await removeAvatarApi();
      if (!res.ok) {
        setAvatarError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      onProfileUpdated(res.data);
      setAvatarSuccess(t.settings.avatarRemoved);
    } catch {
      setAvatarError(t.apiErrors.fallback);
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSaveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingProfile) return;

    setProfileError(null);
    setProfileSuccess(null);

    const nextDisplay = displayName.trim();
    const nextUsername = username.trim();
    const nextBio = bio.trim();

    if (!nextDisplay) {
      setProfileError(t.auth.validation.displayNameRequired);
      return;
    }
    if (nextDisplay.length > 64) {
      setProfileError(t.auth.validation.displayNameTooLong);
      return;
    }
    if (!USERNAME_PATTERN.test(nextUsername)) {
      setProfileError(t.auth.validation.usernameInvalid);
      return;
    }

    setSavingProfile(true);
    try {
      const res = await updateMyProfile({
        displayName: nextDisplay,
        username: nextUsername,
        bio: nextBio,
        birthDate: birthDate.trim() ? birthDate.trim() : null,
        birthDateShowYear,
        showBioInProfile,
      });

      if (!res.ok) {
        setProfileError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }

      onProfileUpdated(res.data);
      setDisplayName(res.data.displayName);
      setUsername(res.data.username);
      setBio(res.data.bio);
      setBirthDate(res.data.birthDate ?? '');
      setBirthDateShowYear(res.data.birthDateShowYear ?? true);
      setShowBioInProfile(res.data.showBioInProfile ?? true);
      setUsernameCheck({ state: 'idle' });
      setProfileSuccess(t.settings.profileUpdated);
    } catch {
      setProfileError(t.apiErrors.fallback);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDiscardChanges = () => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setUsername(profile.username);
    setBio(profile.bio);
    setBirthDate(profile.birthDate ?? '');
    setBirthDateShowYear(profile.birthDateShowYear ?? true);
    setShowBioInProfile(profile.showBioInProfile ?? true);
    setUsernameCheck({ state: 'idle' });
    setProfileError(null);
    setProfileSuccess(null);
  };

  const isProfileDirty = Boolean(
    profile &&
      (displayName.trim() !== profile.displayName ||
        username.trim() !== profile.username ||
        bio.trim() !== profile.bio ||
        (birthDate.trim() || null) !== (profile.birthDate ?? null) ||
        birthDateShowYear !== (profile.birthDateShowYear ?? true) ||
        showBioInProfile !== (profile.showBioInProfile ?? true)),
  );

  const handleLogoutClick = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % settingsTabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + settingsTabs.length) % settingsTabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = settingsTabs.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const targetTab = settingsTabs[nextIndex];
    setActiveTab(targetTab.id);
    tabRefs.current[nextIndex]?.focus();
  };

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    description: string;
    icon: typeof Monitor;
  }> = [
    {
      value: 'system',
      label: formatText(t.settings.themeSystemLabel, {
        current:
          systemTheme === 'dark'
            ? t.settings.currentlyDark
            : t.settings.currentlyLight,
      }),
      description: t.settings.themeSystemDesc,
      icon: Monitor,
    },
    {
      value: 'light',
      label: t.settings.themeLightLabel,
      description: t.settings.themeLightDesc,
      icon: Sun,
    },
    {
      value: 'dark',
      label: t.settings.themeDarkLabel,
      description: t.settings.themeDarkDesc,
      icon: Moon,
    },
  ];

  const languageOptions: Array<{ value: Locale; label: string; code: string }> = [
    { value: 'en', label: t.common.english, code: 'EN' },
    { value: 'ru', label: t.common.russian, code: 'RU' },
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-6 sm:px-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[var(--musey-text-primary)]">
          {t.settings.title}
        </h2>
        <p className="mt-1 text-sm text-[var(--musey-text-secondary)]">
          {t.settings.subtitle}
        </p>
      </div>

      <div
        role="tablist"
        aria-label={t.settings.tabsAria}
        className="flex gap-2 overflow-x-auto border-b border-[var(--musey-border)]"
      >
        {settingsTabs.map((tab, index) => {
          const selected = activeTab === tab.id;
          const tabId = `${idPrefix}-tab-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className="musey-tab shrink-0 px-3 py-2.5 text-sm font-medium text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]"
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-appearance`}
        hidden={activeTab !== 'appearance'}
      >
        <div className="space-y-5">
          {appearance && onUpdateAppearance ? (
            <AppearanceSettingsPanel
              appearance={appearance}
              onUpdateAppearance={onUpdateAppearance}
            />
          ) : null}

          <fieldset className="musey-glass rounded-3xl border border-white/10 p-5">
            <legend className="px-1 text-sm font-semibold text-[var(--musey-text-primary)]">
              {t.settings.colorSchemeLegend}
            </legend>
            <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
              {t.settings.colorSchemeDescription}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {themeOptions.map((option) => {
                const Icon = option.icon;
                const checked = themePreference === option.value;
                return (
                  <label
                    key={option.value}
                    className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors ${
                      checked
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] hover:border-[var(--musey-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Icon
                        className={`h-4 w-4 ${
                          checked
                            ? 'text-[var(--musey-accent)]'
                            : 'text-[var(--musey-text-secondary)]'
                        }`}
                        aria-hidden="true"
                      />
                      <input
                        type="radio"
                        name="musey-color-scheme"
                        value={option.value}
                        checked={checked}
                        onChange={() => onSelectTheme(option.value)}
                        className="h-4 w-4"
                      />
                    </div>
                    <span className="text-sm font-semibold text-[var(--musey-text-primary)]">
                      {option.label}
                    </span>
                    <span className="text-xs leading-relaxed text-[var(--musey-text-secondary)]">
                      {option.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="musey-glass rounded-3xl border border-white/10 p-5">
            <legend className="px-1 text-sm font-semibold text-[var(--musey-text-primary)]">
              {t.settings.languageLegend}
            </legend>
            <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
              {t.settings.languageDescription}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {languageOptions.map((option) => {
                const checked = locale === option.value;
                return (
                  <label
                    key={option.value}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-4 transition-colors ${
                      checked
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] hover:border-[var(--musey-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Globe
                        className={`h-4 w-4 ${
                          checked
                            ? 'text-[var(--musey-accent)]'
                            : 'text-[var(--musey-text-secondary)]'
                        }`}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-semibold text-[var(--musey-text-primary)]">
                          {option.label}
                        </p>
                        <p className="font-mono text-[11px] text-[var(--musey-text-muted)]">
                          {option.code}
                        </p>
                      </div>
                    </div>
                    <input
                      type="radio"
                      name="musey-locale"
                      value={option.value}
                      checked={checked}
                      onChange={() => void handleLanguageChange(option.value)}
                      className="h-4 w-4"
                    />
                  </label>
                );
              })}
            </div>
            {languageStatus ? (
              <p
                role="status"
                className="mt-3 text-xs font-medium text-[var(--musey-teal)]"
              >
                {languageStatus}
              </p>
            ) : null}
            {languageError ? (
              <p
                role="alert"
                className="mt-3 text-xs font-medium text-[var(--musey-danger)]"
              >
                {languageError}
              </p>
            ) : null}
          </fieldset>
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-account`}
        hidden={activeTab !== 'account'}
      >
        <div className="space-y-5">
          <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <UserAvatar
                  name={profile?.displayName || user.email}
                  avatarUrl={profile?.avatarUrl}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
                      {profile?.displayName || t.settings.verifiedBadge}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--musey-teal-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--musey-teal)]">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      {t.settings.verifiedBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-xs text-[var(--musey-text-secondary)]">
                    {profile ? `@${profile.username} · ` : ''}
                    {user.email}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogoutClick}
                disabled={loggingOut}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>
                  {loggingOut ? t.settings.signingOut : t.settings.signOut}
                </span>
              </button>
            </div>

            <div className="mt-5 border-t border-[var(--musey-border)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold text-[var(--musey-text-primary)]">
                    {t.settings.avatarTitle}
                  </h4>
                  <p className="mt-0.5 text-xs text-[var(--musey-text-muted)]">
                    {t.settings.avatarHint}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarInputRef}
                    id={`${idPrefix}-avatar-file`}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarSelected}
                    className="visually-hidden"
                  />
                  <button
                    type="button"
                    disabled={avatarBusy || !profile}
                    onClick={() => {
                      setCropUploadMode('primary');
                      avatarInputRef.current?.click();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
                  >
                    {avatarBusy ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {avatarBusy
                        ? t.settings.uploadingAvatar
                        : t.settings.uploadAvatar}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={avatarBusy || !profile}
                    onClick={() => {
                      setCropUploadMode('gallery');
                      avatarInputRef.current?.click();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-medium text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] disabled:opacity-60"
                  >
                    <span>{t.privacy.addGalleryPhoto}</span>
                  </button>

                  <button
                    type="button"
                    disabled={avatarBusy || !profile}
                    onClick={() => {
                      setCropUploadMode('public_fallback');
                      avatarInputRef.current?.click();
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-medium text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] disabled:opacity-60"
                  >
                    <span>{t.privacy.setPublicFallbackBtn}</span>
                  </button>

                  {profile?.avatarUrl ? (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={handleRemoveAvatar}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border-strong)] px-3 text-xs font-medium text-[var(--musey-danger)] hover:bg-[var(--musey-danger-soft)] disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.settings.removeAvatar}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {profile?.photos && profile.photos.length > 0 ? (
                <div className="mt-4 space-y-2">
                  <p className="text-[11px] font-medium text-[var(--musey-text-muted)]">
                    {t.privacy.photosTitle} — {t.privacy.photosHint}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {profile.photos.map((photo) => (
                      <div
                        key={photo.id}
                        className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-2"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.url}
                          alt="Profile"
                          className="h-14 w-14 rounded-lg object-cover"
                        />
                        <div className="flex flex-wrap justify-center gap-1 text-[10px]">
                          {photo.isPrimary ? (
                            <span className="rounded bg-[var(--musey-accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--musey-accent)]">
                              {t.privacy.primaryBadge}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={avatarBusy}
                              onClick={async () => {
                                setAvatarBusy(true);
                                try {
                                  const res = await setProfilePhotoRoleApi(photo.id, 'primary');
                                  if (res.ok) onProfileUpdated(res.data);
                                } finally {
                                  setAvatarBusy(false);
                                }
                              }}
                              className="rounded border border-[var(--musey-border)] px-1.5 py-0.5 text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]"
                            >
                              {t.privacy.makePrimaryBtn}
                            </button>
                          )}
                          {photo.isPublicFallback ? (
                            <span className="rounded bg-[var(--musey-teal-soft)] px-1.5 py-0.5 font-semibold text-[var(--musey-teal)]">
                              {t.privacy.fallbackBadge}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={avatarBusy}
                              onClick={async () => {
                                setAvatarBusy(true);
                                try {
                                  const res = await setProfilePhotoRoleApi(
                                    photo.id,
                                    'public_fallback',
                                  );
                                  if (res.ok) onProfileUpdated(res.data);
                                } finally {
                                  setAvatarBusy(false);
                                }
                              }}
                              className="rounded border border-[var(--musey-border)] px-1.5 py-0.5 text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]"
                            >
                              {t.privacy.makeFallbackBtn}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={avatarBusy}
                            aria-label={t.privacy.deletePhotoBtn}
                            onClick={async () => {
                              setAvatarBusy(true);
                              try {
                                const res = await deleteProfilePhotoApi(photo.id);
                                if (res.ok) onProfileUpdated(res.data);
                              } finally {
                                setAvatarBusy(false);
                              }
                            }}
                            className="rounded px-1 text-[var(--musey-danger)] hover:bg-[var(--musey-danger-soft)]"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {avatarError ? (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
                >
                  <AlertCircle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{avatarError}</span>
                </div>
              ) : null}

              {avatarSuccess ? (
                <p
                  role="status"
                  className="mt-3 flex items-center gap-1.5 text-xs font-medium text-[var(--musey-teal)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{avatarSuccess}</span>
                </p>
              ) : null}
            </div>
          </div>

          <form
            method="POST"
            onSubmit={handleSaveProfile}
            className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5"
          >
            <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
              {t.settings.profileSectionTitle}
            </h3>
            <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
              {t.settings.profileSectionDesc}
            </p>

            {profileError ? (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-danger)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{profileError}</span>
              </div>
            ) : null}

            {profileSuccess ? (
              <div
                role="status"
                className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] px-3.5 py-3 text-xs font-medium text-[var(--musey-text-primary)]"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--musey-teal)]"
                  aria-hidden="true"
                />
                <span>{profileSuccess}</span>
              </div>
            ) : null}

            <div className="mt-4 grid gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${idPrefix}-display-name`}
                  className="text-sm font-medium text-[var(--musey-text-primary)]"
                >
                  {t.auth.displayNameLabel}
                </label>
                <input
                  id={`${idPrefix}-display-name`}
                  name="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={64}
                  required
                  className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-[var(--musey-text-primary)] focus:border-[var(--musey-accent)]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${idPrefix}-username`}
                  className="text-sm font-medium text-[var(--musey-text-primary)]"
                >
                  {t.auth.usernameLabel}
                </label>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 font-mono text-sm text-[var(--musey-text-muted)]"
                  >
                    @
                  </span>
                  <input
                    id={`${idPrefix}-username`}
                    name="username"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUsername(val);
                      const trimmed = val.trim();
                      if (
                        !trimmed ||
                        !profile ||
                        trimmed.toLowerCase() === profile.username.toLowerCase()
                      ) {
                        setUsernameCheck({ state: 'idle' });
                      } else if (!USERNAME_PATTERN.test(trimmed)) {
                        setUsernameCheck({
                          state: 'taken',
                          message: t.auth.validation.usernameInvalid,
                        });
                      } else {
                        setUsernameCheck({ state: 'idle' });
                      }
                    }}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    minLength={3}
                    maxLength={32}
                    required
                    className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] pr-10 pl-8 font-mono text-sm text-[var(--musey-text-primary)] focus:border-[var(--musey-accent)]"
                  />
                  {usernameCheck.state === 'checking' ? (
                    <Loader2
                      className="absolute right-3 h-4 w-4 animate-spin text-[var(--musey-text-muted)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  {usernameCheck.state === 'available' ? (
                    <CheckCircle2
                      className="absolute right-3 h-4 w-4 text-[var(--musey-teal)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
                <div aria-live="polite" className="min-h-4 text-xs">
                  {usernameCheck.state === 'available' &&
                  usernameCheck.username ? (
                    <p className="font-medium text-[var(--musey-teal)]">
                      {formatText(t.auth.usernameAvailable, {
                        username: usernameCheck.username,
                      })}
                    </p>
                  ) : usernameCheck.state === 'taken' ? (
                    <p className="font-medium text-[var(--musey-danger)]">
                      {usernameCheck.message}
                    </p>
                  ) : usernameCheck.state === 'error' ? (
                    <p className="font-medium text-[var(--musey-amber)]">
                      {usernameCheck.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`${idPrefix}-bio`}
                  className="text-sm font-medium text-[var(--musey-text-primary)]"
                >
                  {t.settings.bioLabel}
                </label>
                <textarea
                  id={`${idPrefix}-bio`}
                  name="bio"
                  rows={3}
                  maxLength={280}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={t.settings.bioPlaceholder}
                  className="w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-3.5 text-sm text-[var(--musey-text-primary)] placeholder:text-[var(--musey-text-muted)] focus:border-[var(--musey-accent)]"
                />
                <span className="text-right font-mono text-[11px] text-[var(--musey-text-muted)]">
                  {bio.length}/280
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${idPrefix}-birth-date`}
                    className="text-sm font-medium text-[var(--musey-text-primary)]"
                  >
                    {t.privacy.birthDateLabel}
                  </label>
                  <input
                    id={`${idPrefix}-birth-date`}
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="musey-input w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-sm text-[var(--musey-text-primary)] focus:border-[var(--musey-accent)]"
                  />
                </div>

                <div className="flex flex-col justify-end gap-2 pb-1 text-xs">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={birthDateShowYear}
                      onChange={(e) => setBirthDateShowYear(e.target.checked)}
                      className="h-4 w-4 accent-[var(--musey-accent)]"
                    />
                    <span className="text-[var(--musey-text-primary)]">
                      {t.privacy.birthDateShowYear}
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={showBioInProfile}
                      onChange={(e) => setShowBioInProfile(e.target.checked)}
                      className="h-4 w-4 accent-[var(--musey-accent)]"
                    />
                    <span className="text-[var(--musey-text-primary)]">
                      {t.privacy.showBioToggle}
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {isProfileDirty ? (
                <button
                  type="button"
                  onClick={handleDiscardChanges}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--musey-border-strong)] px-4 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                >
                  {t.settings.discardChanges}
                </button>
              ) : null}
              <button
                type="submit"
                disabled={savingProfile || !profile}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingProfile
                  ? t.settings.savingChanges
                  : t.settings.saveChanges}
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-[var(--musey-danger)]/40 bg-[var(--musey-bg-surface)] p-5">
            <div className="flex items-center gap-2 text-[var(--musey-danger)]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold">
                {t.settings.dangerZoneTitle}
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--musey-text-secondary)]">
              {t.settings.dangerZoneDesc}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
              <Link
                href="/legal/privacy"
                className="font-medium text-[var(--musey-accent)] hover:underline"
              >
                {t.settings.privacyPolicyLink}
              </Link>
              <Link
                href="/legal/terms"
                className="font-medium text-[var(--musey-accent)] hover:underline"
              >
                {t.settings.termsOfServiceLink}
              </Link>
            </div>
            <div className="mt-4">
              <button
                type="button"
                onClick={() => {
                  setDeleteAccountError(null);
                  setDeleteConfirmOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 text-xs font-semibold text-[var(--musey-danger)] hover:opacity-90"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.settings.deleteAccountBtn}</span>
              </button>
            </div>
          </div>
          <details
            open={initialTab === 'platform'}
            className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5"
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-[var(--musey-text-primary)]">
              <Server
                className="h-4 w-4 text-[var(--musey-accent)]"
                aria-hidden="true"
              />
              <span>
                {t.common.advancedOptions} · {t.settings.tabs.platform}
              </span>
            </summary>

            <div className="mt-4 space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-[var(--musey-text-primary)]">
                  {t.settings.platformTitle}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--musey-text-secondary)]">
                  {t.settings.platformDesc}
                </p>
                <dl className="mt-3 grid gap-3 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[var(--musey-text-muted)]">
                      {t.settings.serviceLabel}
                    </dt>
                    <dd className="mt-0.5 font-mono text-[var(--musey-text-primary)]">
                      {health?.service ?? 'musey-api'} v{health?.version ?? '0.4.0'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--musey-text-muted)]">
                      {t.settings.supabaseLabel}
                    </dt>
                    <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[var(--musey-teal)]">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      {health?.supabaseConfigured
                        ? t.settings.supabaseVerified
                        : t.settings.supabaseMissing}
                    </dd>
                  </div>
                </dl>
              </div>

              {storageQuota ? (
                <div className="border-t border-[var(--musey-border)] pt-4">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-[var(--musey-teal)]" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-[var(--musey-text-primary)]">
                      {t.settings.storageQuotaTitle}
                    </h3>
                  </div>
                  <p className="mt-2 font-mono text-xs text-[var(--musey-text-secondary)]">
                    {formatText(t.settings.storageQuotaUsed, {
                      used: formatFileSize(storageQuota.usedBytes, locale),
                      quota: formatFileSize(storageQuota.quotaBytes, locale),
                      percent: storageQuota.usagePercent,
                    })}
                  </p>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--musey-bg-elevated)]">
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(2, storageQuota.usagePercent))}%`,
                      }}
                      className={`h-full rounded-full ${
                        storageQuota.thresholdStatus === 'blocked' ||
                        storageQuota.thresholdStatus === 'critical'
                          ? 'bg-[var(--musey-danger)]'
                          : storageQuota.thresholdStatus === 'warning'
                            ? 'bg-[var(--musey-amber)]'
                            : 'bg-[var(--musey-teal)]'
                      }`}
                    />
                  </div>
                  <p className="mt-2 text-xs font-medium text-[var(--musey-text-muted)]">
                    {storageQuota.thresholdStatus === 'blocked'
                      ? t.settings.storageStatusBlocked
                      : storageQuota.thresholdStatus === 'critical'
                        ? t.settings.storageStatusCritical
                        : storageQuota.thresholdStatus === 'warning'
                          ? t.settings.storageStatusWarning
                          : t.settings.storageStatusOk}
                  </p>
                </div>
              ) : null}
            </div>
          </details>
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-privacy`}
        hidden={activeTab !== 'privacy'}
      >
        <PrivacySettingsTab
          profile={profile}
          blockedUsers={blockedUsers}
          onProfileUpdated={onProfileUpdated}
          onUnblockUser={onUnblockUser}
        />
      </div>

      <ModalDialog
        open={deleteConfirmOpen}
        onClose={() => {
          if (!deletingAccount) setDeleteConfirmOpen(false);
        }}
        title={t.settings.dangerZoneTitle}
        closeLabel={t.common.close}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-[var(--musey-text-secondary)]">
            {t.settings.deleteAccountConfirm}
          </p>
          {deleteAccountError ? (
            <p
              role="alert"
              className="rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--musey-danger)]"
            >
              {deleteAccountError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deletingAccount}
              onClick={() => setDeleteConfirmOpen(false)}
              className="inline-flex h-9 items-center rounded-xl border border-[var(--musey-border-strong)] px-3.5 text-xs font-medium text-[var(--musey-text-primary)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={deletingAccount}
              onClick={async () => {
                setDeletingAccount(true);
                setDeleteAccountError(null);
                try {
                  const res = await deleteOwnAccountApi();
                  if (!res.ok) {
                    setDeleteAccountError(
                      translateApiError(locale, res.error.code, res.error.message),
                    );
                    return;
                  }
                  setDeleteConfirmOpen(false);
                  onAccountDeleted?.();
                } catch {
                  setDeleteAccountError(t.apiErrors.fallback);
                } finally {
                  setDeletingAccount(false);
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--musey-danger)] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              {deletingAccount ? t.settings.deletingAccount : t.settings.deleteAccountBtn}
            </button>
          </div>
        </div>
      </ModalDialog>

      <AvatarCropModal
        imageSrc={cropImageSrc}
        displayName={profile?.displayName || user.email}
        username={profile?.username}
        saving={avatarBusy}
        error={avatarError}
        onCancel={handleCancelAvatarCrop}
        onSave={handleSaveCroppedAvatar}
      />
    </div>
  );
}

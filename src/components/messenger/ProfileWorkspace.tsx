'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  Loader2,
  Palette,
  Plus,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AuthUserSummary,
  ProfileBannerPattern,
  ProfileCardStyle,
  ProfilePhotoItem,
  ProfileThemeSettings,
  UserProfile,
} from '@/contracts';
import {
  DEFAULT_PROFILE_THEME,
  getPatternDataUri,
  getProfileBannerCss,
  PROFILE_BANNER_COLORS,
} from '@/client/appearance';
import {
  deleteProfilePhotoApi,
  setProfilePhotoRoleApi,
  updateMyProfile,
  uploadAvatarApi,
  uploadProfileGalleryPhotoApi,
} from '@/client/api-client';
import { translateApiError } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AvatarCropModal } from './AvatarCropModal';
import { AvatarLightboxModal } from './AvatarLightboxModal';

interface ProfileWorkspaceProps {
  user: AuthUserSummary;
  profile: UserProfile | null;
  onProfileUpdated: (profile: UserProfile) => void;
  onOpenPrivacySettings: () => void;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,32}$/;
const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const BANNER_PATTERNS: ProfileBannerPattern[] = [
  'none',
  'sparkles',
  'waves',
  'stars',
  'hearts',
  'geometry',
  'music',
];
const PATTERN_EMOJIS = ['✨', '🌊', '⭐', '💜', '🎵', '🦋', '🔥', '❄️'];

export function ProfileWorkspace({
  user,
  profile,
  onProfileUpdated,
  onOpenPrivacySettings,
}: ProfileWorkspaceProps) {
  const { locale, t } = useI18n();
  const idPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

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
  const [theme, setTheme] = useState<ProfileThemeSettings>(
    profile?.profileTheme ?? DEFAULT_PROFILE_THEME,
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [cropMode, setCropMode] = useState<
    'primary' | 'gallery' | 'public_fallback'
  >('primary');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const [syncedProfile, setSyncedProfile] = useState(profile);
  if (profile && syncedProfile !== profile) {
    setSyncedProfile(profile);
    setDisplayName(profile.displayName);
    setUsername(profile.username);
    setBio(profile.bio);
    setBirthDate(profile.birthDate ?? '');
    setBirthDateShowYear(profile.birthDateShowYear ?? true);
    setShowBioInProfile(profile.showBioInProfile ?? true);
    setTheme(profile.profileTheme ?? DEFAULT_PROFILE_THEME);
  }

  useEffect(() => {
    return () => {
      if (cropImageSrc) URL.revokeObjectURL(cropImageSrc);
    };
  }, [cropImageSrc]);

  const photos: ProfilePhotoItem[] =
    profile?.photos && profile.photos.length > 0
      ? profile.photos
      : profile?.avatarUrl
        ? [
            {
              id: 'fallback-own',
              url: profile.avatarUrl,
              isPrimary: true,
              isPublicFallback: false,
              sortOrder: 0,
              createdAt: profile.updatedAt,
            },
          ]
        : [];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || avatarBusy) return;
    setAvatarError(null);
    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setAvatarError(t.settings.avatarInvalidType);
      return;
    }
    if (file.size > MAX_AVATAR_BYTES * 5) {
      setAvatarError(t.settings.avatarTooLarge);
      return;
    }
    const url = URL.createObjectURL(file);
    setCropImageSrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  };

  const handleSaveCropped = async (croppedFile: File) => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res =
        cropMode === 'primary'
          ? await uploadAvatarApi(croppedFile)
          : await uploadProfileGalleryPhotoApi(croppedFile, cropMode);
      if (!res.ok) {
        setAvatarError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      onProfileUpdated(res.data);
      setCropImageSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;
    const nextDisplay = displayName.trim();
    const nextUsername = username.trim();
    if (!nextDisplay) {
      setSaveError(t.auth.validation.displayNameRequired);
      return;
    }
    if (!USERNAME_PATTERN.test(nextUsername)) {
      setSaveError(t.auth.validation.usernameInvalid);
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const res = await updateMyProfile({
        displayName: nextDisplay,
        username: nextUsername,
        bio: bio.trim(),
        birthDate: birthDate.trim() ? birthDate.trim() : null,
        birthDateShowYear,
        showBioInProfile,
        profileTheme: theme,
      });
      if (!res.ok) {
        setSaveError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      onProfileUpdated(res.data);
      setSaveSuccess(t.settings.profileUpdated);
    } finally {
      setSaving(false);
    }
  };

  const bannerCss = getProfileBannerCss(theme.bannerColor);
  const patternUrl = getPatternDataUri(theme.pattern, theme.patternEmoji);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5 pb-24 sm:px-8 sm:pb-8">
      {/* Telegram-style Profile Header Card */}
      <section className="musey-glass relative overflow-hidden rounded-[2rem] border border-[var(--musey-border-strong)] shadow-xl">
        <div
          style={{ backgroundImage: bannerCss }}
          className="relative h-36 w-full sm:h-44"
        >
          {patternUrl ? (
            <div
              aria-hidden="true"
              style={{ backgroundImage: patternUrl }}
              className="absolute inset-0 bg-repeat opacity-45"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
          <div className="absolute top-3 right-3 flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenPrivacySettings}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-black/35 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/50"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.settings.tabs.privacy}</span>
            </button>
          </div>
        </div>

        <div
          className={`relative px-5 pb-5 ${
            theme.cardStyle === 'solid'
              ? 'bg-[var(--musey-bg-surface)]'
              : theme.cardStyle === 'gradient'
                ? 'bg-gradient-to-b from-[var(--musey-glass-strong)] to-[var(--musey-accent-soft)]'
                : 'musey-glass'
          }`}
        >
          <div className="-mt-11 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-end gap-3.5">
              <button
                type="button"
                onClick={() => {
                  if (photos.length > 0) setLightboxIdx(0);
                }}
                aria-label={t.profile.openAvatarGallery}
                className="group relative rounded-full ring-4 ring-[var(--musey-bg-canvas)] transition-transform hover:scale-[1.03]"
              >
                <UserAvatar
                  name={profile?.displayName || user.email}
                  avatarUrl={profile?.avatarUrl}
                  size="lg"
                  isOnline
                />
                {photos.length > 1 ? (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    1/{photos.length}
                  </span>
                ) : null}
              </button>
              <div className="pb-1">
                <h2 className="text-lg font-bold tracking-tight text-[var(--musey-text-primary)]">
                  {profile?.displayName || user.email}
                </h2>
                <p className="font-mono text-xs text-[var(--musey-accent)]">
                  @{profile?.username || 'user'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="visually-hidden"
              />
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => {
                  setCropMode('primary');
                  fileInputRef.current?.click();
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white shadow hover:opacity-95 disabled:opacity-60"
              >
                {avatarBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                <span>{t.settings.uploadAvatar}</span>
              </button>
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => {
                  setCropMode('gallery');
                  fileInputRef.current?.click();
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t.privacy.addGalleryPhoto}</span>
              </button>
            </div>
          </div>

          {profile?.bio ? (
            <p className="mt-3 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
              {profile.bio}
            </p>
          ) : null}

          {profile?.birthDate ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[var(--musey-text-muted)]">
              <Calendar className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
              <span>{profile.birthDate}</span>
            </p>
          ) : null}

          {avatarError ? (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3 py-2 text-xs text-[var(--musey-danger)]"
            >
              {avatarError}
            </p>
          ) : null}

          {photos.length > 0 ? (
            <div className="mt-4 border-t border-[var(--musey-border)] pt-3.5">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
                  {t.privacy.photosTitle} ({photos.length})
                </p>
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => {
                    setCropMode('public_fallback');
                    fileInputRef.current?.click();
                  }}
                  className="text-[11px] font-semibold text-[var(--musey-accent)] hover:underline"
                >
                  {t.privacy.setPublicFallbackBtn}
                </button>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {photos.map((photo, i) => (
                  <div
                    key={photo.id}
                    className="group relative shrink-0 overflow-hidden rounded-2xl border border-[var(--musey-border-strong)]"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIdx(i)}
                      className="block h-20 w-20 cursor-zoom-in overflow-hidden"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.url}
                        alt={profile?.displayName || 'Avatar'}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    </button>
                    {photo.isPrimary ? (
                      <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        {t.privacy.primaryBadge}
                      </span>
                    ) : photo.isPublicFallback ? (
                      <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-teal-600/85 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        {t.privacy.fallbackBadge}
                      </span>
                    ) : null}
                    {!photo.id.startsWith('fallback-') ? (
                      <button
                        type="button"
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
                        className="absolute top-1 right-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white opacity-0 transition-opacity group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Profile Banner & Card Customization */}
      <section className="musey-glass rounded-3xl border border-[var(--musey-border)] p-5">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-[var(--musey-accent)]" />
          <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.profile.customizeBannerTitle}
          </h3>
        </div>
        <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
          {t.profile.customizeBannerDesc}
        </p>

        <div className="mt-4 space-y-4">
          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.profile.bannerColorLabel}
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {PROFILE_BANNER_COLORS.map((c) => {
                const active = theme.bannerColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setTheme((prev) => ({ ...prev, bannerColor: c.id }))}
                    style={{ backgroundImage: c.css }}
                    className={`h-10 rounded-xl border transition-transform hover:scale-[1.03] ${
                      active
                        ? 'border-white ring-2 ring-[var(--musey-accent)]'
                        : 'border-white/20'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                {t.profile.bannerPatternLabel}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {BANNER_PATTERNS.map((pat) => (
                  <button
                    key={pat}
                    type="button"
                    onClick={() => setTheme((prev) => ({ ...prev, pattern: pat }))}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
                      theme.pattern === pat
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
                    }`}
                  >
                    {t.profile.patterns[pat]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
                {t.profile.patternEmojiLabel}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PATTERN_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() =>
                      setTheme((prev) => ({ ...prev, patternEmoji: emoji }))
                    }
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border text-base ${
                      theme.patternEmoji === emoji
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)]'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.profile.cardStyleLabel}
            </p>
            <div className="mt-2 flex gap-2">
              {(['glass', 'solid', 'gradient'] as ProfileCardStyle[]).map(
                (style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() =>
                      setTheme((prev) => ({ ...prev, cardStyle: style }))
                    }
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      theme.cardStyle === style
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
                    }`}
                  >
                    {t.profile.cardStyles[style]}
                  </button>
                ),
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Profile Details Form */}
      <form
        onSubmit={handleSaveProfile}
        className="musey-glass rounded-3xl border border-[var(--musey-border)] p-5"
      >
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--musey-accent)]" />
          <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.settings.profileSectionTitle}
          </h3>
        </div>

        {saveError ? (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] p-3 text-xs text-[var(--musey-danger)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{saveError}</span>
          </div>
        ) : null}

        {saveSuccess ? (
          <div
            role="status"
            className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--musey-teal)] bg-[var(--musey-teal-soft)] p-3 text-xs text-[var(--musey-text-primary)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--musey-teal)]" />
            <span>{saveSuccess}</span>
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-display`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.auth.displayNameLabel}
            </label>
            <input
              id={`${idPrefix}-display`}
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={64}
              required
              className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-sm text-[var(--musey-text-primary)]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-uname`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.auth.usernameLabel}
            </label>
            <input
              id={`${idPrefix}-uname`}
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              minLength={3}
              maxLength={32}
              required
              className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 font-mono text-sm text-[var(--musey-text-primary)]"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-1.5">
          <label
            htmlFor={`${idPrefix}-bio`}
            className="text-xs font-semibold text-[var(--musey-text-primary)]"
          >
            {t.settings.bioLabel}
          </label>
          <textarea
            id={`${idPrefix}-bio`}
            rows={3}
            maxLength={280}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={t.settings.bioPlaceholder}
            className="w-full rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-3 text-sm text-[var(--musey-text-primary)]"
          />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-bdate`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.privacy.birthDateLabel}
            </label>
            <input
              id={`${idPrefix}-bdate`}
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-sm text-[var(--musey-text-primary)]"
            />
          </div>

          <div className="flex flex-col justify-end gap-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={birthDateShowYear}
                onChange={(e) => setBirthDateShowYear(e.target.checked)}
                className="h-4 w-4 accent-[var(--musey-accent)]"
              />
              <span>{t.privacy.birthDateShowYear}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={showBioInProfile}
                onChange={(e) => setShowBioInProfile(e.target.checked)}
                className="h-4 w-4 accent-[var(--musey-accent)]"
              />
              <span>{t.privacy.showBioToggle}</span>
            </label>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={saving || !profile}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--musey-accent)] px-6 text-xs font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{saving ? t.settings.savingChanges : t.settings.saveChanges}</span>
          </button>
        </div>
      </form>

      {cropImageSrc ? (
        <AvatarCropModal
          imageSrc={cropImageSrc}
          displayName={profile?.displayName || user.email}
          username={profile?.username}
          saving={avatarBusy}
          error={avatarError}
          onCancel={() => {
            setCropImageSrc((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return null;
            });
          }}
          onSave={handleSaveCropped}
        />
      ) : null}

      <AvatarLightboxModal
        open={lightboxIdx !== null}
        photos={photos}
        initialIndex={lightboxIdx ?? 0}
        ownerName={profile?.displayName || user.email}
        isOwnProfile
        onClose={() => setLightboxIdx(null)}
        onMakePrimary={async (photoId) => {
          const res = await setProfilePhotoRoleApi(photoId, 'primary');
          if (res.ok) onProfileUpdated(res.data);
        }}
        onMakeFallback={async (photoId) => {
          const res = await setProfilePhotoRoleApi(photoId, 'public_fallback');
          if (res.ok) onProfileUpdated(res.data);
        }}
        onDeletePhoto={async (photoId) => {
          const res = await deleteProfilePhotoApi(photoId);
          if (res.ok) onProfileUpdated(res.data);
        }}
      />
    </div>
  );
}

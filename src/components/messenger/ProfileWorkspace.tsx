'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Palette,
  Plus,
  RotateCcw,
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
  PROFILE_NAME_COLORS,
} from '@/client/appearance';
import { optimizePhotoBeforeUpload } from '@/client/media-optimizer';
import {
  checkUsernameAvailabilityApi,
  deleteProfileCoverApi,
  deleteProfilePhotoApi,
  reorderProfilePhotosApi,
  setProfilePhotoRoleApi,
  updateMyProfile,
  uploadAvatarApi,
  uploadProfileCoverApi,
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
  onDirtyChange?: (dirty: boolean) => void;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,32}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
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
const STATUS_EMOJIS = ['', '⚡', '🎧', '💻', '🌙', '☕', '🚀', '🎨', '❤️'];

function deriveNameParts(profile: UserProfile | null): {
  first: string;
  last: string;
} {
  if (!profile) return { first: '', last: '' };
  const themeFirst = profile.profileTheme?.firstName;
  const themeLast = profile.profileTheme?.lastName;
  if (themeFirst !== undefined || themeLast !== undefined) {
    return {
      first: themeFirst ?? '',
      last: themeLast ?? '',
    };
  }
  const trimmed = profile.displayName.trim();
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx === -1) return { first: trimmed, last: '' };
  return {
    first: trimmed.slice(0, spaceIdx).trim(),
    last: trimmed.slice(spaceIdx + 1).trim(),
  };
}

function normalizeTheme(theme?: ProfileThemeSettings | null): ProfileThemeSettings {
  return {
    bannerColor: theme?.bannerColor ?? DEFAULT_PROFILE_THEME.bannerColor,
    pattern: theme?.pattern ?? DEFAULT_PROFILE_THEME.pattern,
    patternEmoji: theme?.patternEmoji ?? DEFAULT_PROFILE_THEME.patternEmoji,
    patternOpacity:
      typeof theme?.patternOpacity === 'number'
        ? theme.patternOpacity
        : DEFAULT_PROFILE_THEME.patternOpacity ?? 0.22,
    nameColor: theme?.nameColor ?? null,
    statusEmoji: theme?.statusEmoji ?? null,
    coverUrl: theme?.coverUrl ?? null,
    firstName: theme?.firstName ?? null,
    lastName: theme?.lastName ?? null,
    cardStyle: theme?.cardStyle ?? DEFAULT_PROFILE_THEME.cardStyle,
  };
}

export function ProfileWorkspace({
  user,
  profile,
  onProfileUpdated,
  onOpenPrivacySettings,
  onDirtyChange,
}: ProfileWorkspaceProps) {
  const { locale, t } = useI18n();
  const idPrefix = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialParts = deriveNameParts(profile);
  const [firstName, setFirstName] = useState(initialParts.first);
  const [lastName, setLastName] = useState(initialParts.last);
  const [username, setUsername] = useState(profile?.username ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [birthDate, setBirthDate] = useState(profile?.birthDate ?? '');
  const [birthDateShowYear, setBirthDateShowYear] = useState(
    profile?.birthDateShowYear ?? true,
  );
  const [showBioInProfile, setShowBioInProfile] = useState(
    profile?.showBioInProfile ?? true,
  );
  const [theme, setTheme] = useState<ProfileThemeSettings>(() =>
    normalizeTheme(profile?.profileTheme),
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken'
  >('idle');

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [cropMode, setCropMode] = useState<
    'primary' | 'gallery' | 'cover'
  >('primary');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const [syncedProfile, setSyncedProfile] = useState(profile);
  if (profile && syncedProfile !== profile) {
    setSyncedProfile(profile);
    const parts = deriveNameParts(profile);
    setFirstName(parts.first);
    setLastName(parts.last);
    setUsername(profile.username);
    setBio(profile.bio);
    setBirthDate(profile.birthDate ?? '');
    setBirthDateShowYear(profile.birthDateShowYear ?? true);
    setShowBioInProfile(profile.showBioInProfile ?? true);
    setTheme(normalizeTheme(profile.profileTheme));
    setUsernameStatus('idle');
  }

  useEffect(() => {
    return () => {
      if (cropImageSrc) URL.revokeObjectURL(cropImageSrc);
    };
  }, [cropImageSrc]);

  // Debounced live @username check
  useEffect(() => {
    const trimmed = username.trim();
    if (
      !profile ||
      trimmed.toLowerCase() === profile.username.toLowerCase() ||
      !USERNAME_PATTERN.test(trimmed)
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setUsernameStatus('checking');
      void checkUsernameAvailabilityApi(trimmed, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res.ok) {
            setUsernameStatus(res.data.available ? 'available' : 'taken');
          } else {
            setUsernameStatus('idle');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setUsernameStatus('idle');
        });
    }, 340);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [profile, username]);

  const draftDisplayName = useMemo(() => {
    const combined = [firstName.trim(), lastName.trim()]
      .filter(Boolean)
      .join(' ');
    return combined || profile?.displayName || user.email;
  }, [firstName, lastName, profile?.displayName, user.email]);

  const baselineTheme = useMemo(
    () => normalizeTheme(profile?.profileTheme),
    [profile?.profileTheme],
  );
  const baselineParts = useMemo(() => deriveNameParts(profile), [profile]);

  const isDirty = useMemo(() => {
    if (!profile) return false;
    return (
      firstName.trim() !== baselineParts.first ||
      lastName.trim() !== baselineParts.last ||
      username.trim() !== profile.username ||
      bio.trim() !== (profile.bio ?? '') ||
      birthDate.trim() !== (profile.birthDate ?? '') ||
      birthDateShowYear !== (profile.birthDateShowYear ?? true) ||
      showBioInProfile !== (profile.showBioInProfile ?? true) ||
      theme.bannerColor !== baselineTheme.bannerColor ||
      theme.pattern !== baselineTheme.pattern ||
      theme.patternEmoji !== baselineTheme.patternEmoji ||
      (theme.patternOpacity ?? 0.22) !== (baselineTheme.patternOpacity ?? 0.22) ||
      (theme.nameColor ?? null) !== (baselineTheme.nameColor ?? null) ||
      (theme.statusEmoji ?? null) !== (baselineTheme.statusEmoji ?? null) ||
      (theme.coverUrl ?? null) !== (baselineTheme.coverUrl ?? null) ||
      theme.cardStyle !== baselineTheme.cardStyle
    );
  }, [
    baselineParts.first,
    baselineParts.last,
    baselineTheme,
    bio,
    birthDate,
    birthDateShowYear,
    firstName,
    lastName,
    profile,
    showBioInProfile,
    theme,
    username,
  ]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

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
      const optimized = await optimizePhotoBeforeUpload(croppedFile, {
        maxDimension: cropMode === 'cover' ? 1440 : 768,
        quality: cropMode === 'cover' ? 0.85 : 0.88,
      });
      const uploadFile = optimized.file;
      const res =
        cropMode === 'cover'
          ? await uploadProfileCoverApi(uploadFile)
          : cropMode === 'primary'
            ? await uploadAvatarApi(uploadFile)
            : await uploadProfileGalleryPhotoApi(uploadFile, cropMode);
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

  const handleRemoveCover = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res = await deleteProfileCoverApi();
      if (!res.ok) {
        setAvatarError(
          translateApiError(locale, res.error.code, res.error.message),
        );
        return;
      }
      onProfileUpdated(res.data);
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleMovePhoto = useCallback(
    async (photoId: string, dir: -1 | 1) => {
      if (avatarBusy || !profile?.photos || profile.photos.length < 2) return;
      const list = [...profile.photos];
      const idx = list.findIndex((p) => p.id === photoId);
      const targetIdx = idx + dir;
      if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;
      const [moved] = list.splice(idx, 1);
      list.splice(targetIdx, 0, moved);
      setAvatarBusy(true);
      try {
        const res = await reorderProfilePhotosApi(list.map((p) => p.id));
        if (res.ok) {
          onProfileUpdated(res.data);
        } else {
          setAvatarError(
            translateApiError(locale, res.error.code, res.error.message),
          );
        }
      } finally {
        setAvatarBusy(false);
      }
    },
    [avatarBusy, locale, onProfileUpdated, profile?.photos],
  );

  const handleDiscard = () => {
    if (!profile) return;
    const parts = deriveNameParts(profile);
    setFirstName(parts.first);
    setLastName(parts.last);
    setUsername(profile.username);
    setBio(profile.bio);
    setBirthDate(profile.birthDate ?? '');
    setBirthDateShowYear(profile.birthDateShowYear ?? true);
    setShowBioInProfile(profile.showBioInProfile ?? true);
    setTheme(normalizeTheme(profile.profileTheme));
    setSaveError(null);
    setSaveSuccess(null);
    setUsernameStatus('idle');
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!profile || saving) return;

    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const nextDisplay = [cleanFirst, cleanLast].filter(Boolean).join(' ');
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

    const payloadTheme: ProfileThemeSettings = {
      ...theme,
      firstName: cleanFirst || null,
      lastName: cleanLast || null,
    };

    try {
      const res = await updateMyProfile({
        displayName: nextDisplay,
        username: nextUsername,
        bio: bio.trim(),
        birthDate: birthDate.trim() ? birthDate.trim() : null,
        birthDateShowYear,
        showBioInProfile,
        profileTheme: payloadTheme,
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
  const patternOpacity =
    typeof theme.patternOpacity === 'number' ? theme.patternOpacity : 0.22;
  const customBannerHex = HEX_COLOR_RE.test(theme.bannerColor)
    ? theme.bannerColor
    : '#2b5278';
  const customNameHex =
    theme.nameColor && HEX_COLOR_RE.test(theme.nameColor)
      ? theme.nameColor
      : '#3390ec';

  return (
    <form
      onSubmit={handleSaveProfile}
      className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5 pb-28 sm:px-8 sm:pb-14"
    >
      {/* Live Telegram Profile Preview Card */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] shadow-sm">
        <div
          style={
            theme.coverUrl
              ? {
                  backgroundImage: `url(${theme.coverUrl})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }
              : { backgroundImage: bannerCss }
          }
          className="relative h-36 w-full sm:h-44"
        >
          {patternUrl && !theme.coverUrl ? (
            <div
              aria-hidden="true"
              style={{ backgroundImage: patternUrl, opacity: patternOpacity }}
              className="absolute inset-0 bg-repeat"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
          <div className="absolute top-3 right-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => {
                setCropMode('cover');
                fileInputRef.current?.click();
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/25 bg-black/40 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/60 disabled:opacity-60"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.profile.uploadCoverBtn}</span>
            </button>
            {theme.coverUrl ? (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => void handleRemoveCover()}
                aria-label={t.profile.removeCoverBtn}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-white/25 bg-black/45 px-2.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-rose-600/80 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onOpenPrivacySettings}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/25 bg-black/40 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/60"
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
                ? 'bg-gradient-to-b from-[var(--musey-bg-surface)] to-[var(--musey-accent-soft)]'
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
                className="group relative rounded-full ring-4 ring-[var(--musey-bg-surface)] transition-transform hover:scale-[1.03]"
              >
                <UserAvatar
                  name={draftDisplayName}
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
                <h2
                  style={theme.nameColor ? { color: theme.nameColor } : undefined}
                  className="flex items-center gap-1.5 text-lg font-bold tracking-tight text-[var(--musey-text-primary)]"
                >
                  <span>{draftDisplayName}</span>
                  {theme.statusEmoji ? (
                    <span aria-hidden="true" className="text-base">
                      {theme.statusEmoji}
                    </span>
                  ) : null}
                </h2>
                <p className="font-mono text-xs text-[var(--musey-accent)]">
                  @{username.trim() || profile?.username || 'user'}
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
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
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

          {bio.trim() ? (
            <p className="mt-3 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
              {bio.trim()}
            </p>
          ) : null}

          {birthDate.trim() ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[var(--musey-text-muted)]">
              <Calendar className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
              <span>{birthDate.trim()}</span>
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
              </div>

              <div className="flex gap-3 overflow-x-auto pb-1.5">
                {photos.map((photo, i) => (
                  <div
                    key={photo.id}
                    className="group relative flex shrink-0 flex-col gap-1"
                  >
                    <div className="relative overflow-hidden rounded-2xl border border-[var(--musey-border-strong)]">
                      <button
                        type="button"
                        onClick={() => setLightboxIdx(i)}
                        className="block h-20 w-20 cursor-zoom-in overflow-hidden"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.url}
                          alt={draftDisplayName}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      </button>

                      {photo.isPrimary ? (
                        <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                          {t.privacy.primaryBadge}
                        </span>
                      ) : null}

                      {!photo.id.startsWith('fallback-') ? (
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
                          className="absolute top-1 right-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>

                    {!photo.id.startsWith('fallback-') && photos.length > 1 ? (
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          disabled={avatarBusy || i === 0}
                          aria-label={t.profile.movePhotoLeft}
                          onClick={() => void handleMovePhoto(photo.id, -1)}
                          className="inline-flex h-6 w-7 items-center justify-center rounded-md border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] disabled:opacity-35"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={avatarBusy || i === photos.length - 1}
                          aria-label={t.profile.movePhotoRight}
                          onClick={() => void handleMovePhoto(photo.id, 1)}
                          className="inline-flex h-6 w-7 items-center justify-center rounded-md border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] disabled:opacity-35"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Personal Info Section */}
      <section className="rounded-3xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--musey-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
              {t.settings.profileSectionTitle}
            </h3>
          </div>
          {isDirty ? (
            <span className="rounded-full bg-[var(--musey-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--musey-accent)]">
              {t.profile.unsavedChangesNotice}
            </span>
          ) : null}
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

        {saveSuccess && !isDirty ? (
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
              htmlFor={`${idPrefix}-fname`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.profile.firstNameLabel}
            </label>
            <input
              id={`${idPrefix}-fname`}
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              maxLength={32}
              required
              className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-sm text-[var(--musey-text-primary)]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-lname`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.profile.lastNameLabel}
            </label>
            <input
              id={`${idPrefix}-lname`}
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              maxLength={32}
              className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-sm text-[var(--musey-text-primary)]"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-uname`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.auth.usernameLabel}
            </label>
            {usernameStatus === 'checking' ? (
              <span className="text-[11px] text-[var(--musey-text-muted)]">
                {t.profile.usernameChecking}
              </span>
            ) : usernameStatus === 'available' ? (
              <span className="text-[11px] font-medium text-[var(--musey-teal)]">
                {t.profile.usernameAvailable}
              </span>
            ) : usernameStatus === 'taken' ? (
              <span className="text-[11px] font-medium text-[var(--musey-danger)]">
                {t.profile.usernameTaken}
              </span>
            ) : null}
          </div>
          <input
            id={`${idPrefix}-uname`}
            type="text"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setUsernameStatus('idle');
            }}
            minLength={3}
            maxLength={32}
            required
            className="musey-input rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 font-mono text-sm text-[var(--musey-text-primary)]"
          />
        </div>

        <div className="mt-4 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-bio`}
              className="text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.settings.bioLabel}
            </label>
            <span className="font-mono text-[11px] text-[var(--musey-text-muted)]">
              {bio.length}/280
            </span>
          </div>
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
      </section>

      {/* Banner, Name Color, Status Emoji & Pattern Customization */}
      <section className="rounded-3xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-[var(--musey-accent)]" />
          <h3 className="text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.profile.customizeBannerTitle}
          </h3>
        </div>
        <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
          {t.profile.customizeBannerDesc}
        </p>

        <div className="mt-4 space-y-5">
          {/* Status Emoji */}
          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.profile.statusEmojiLabel}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {STATUS_EMOJIS.map((emoji) => {
                const active = (theme.statusEmoji ?? '') === emoji;
                return (
                  <button
                    key={emoji || 'none'}
                    type="button"
                    onClick={() =>
                      setTheme((prev) => ({
                        ...prev,
                        statusEmoji: emoji || null,
                      }))
                    }
                    className={`inline-flex h-9 min-w-[36px] items-center justify-center rounded-xl border px-2 text-base ${
                      active
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)]'
                    }`}
                  >
                    {emoji || '—'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Name Color */}
          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.profile.nameColorLabel}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setTheme((prev) => ({ ...prev, nameColor: null }))
                }
                className={`h-8 rounded-full border px-3 text-xs font-medium ${
                  !theme.nameColor
                    ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                    : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
                }`}
              >
                Auto
              </button>
              {PROFILE_NAME_COLORS.map((hex) => {
                const active = theme.nameColor === hex;
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() =>
                      setTheme((prev) => ({ ...prev, nameColor: hex }))
                    }
                    style={{ backgroundColor: hex }}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-transform hover:scale-105 ${
                      active
                        ? 'border-white ring-2 ring-[var(--musey-accent)]'
                        : 'border-white/25'
                    }`}
                  >
                    {active ? <Check className="h-3.5 w-3.5 text-white" /> : null}
                  </button>
                );
              })}
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--musey-text-secondary)]">
                <span>{t.profile.customColorLabel}</span>
                <input
                  type="color"
                  value={customNameHex}
                  onChange={(e) =>
                    setTheme((prev) => ({ ...prev, nameColor: e.target.value }))
                  }
                  className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
            </div>
          </div>

          {/* Banner Gradient + Custom Color */}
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
                    onClick={() =>
                      setTheme((prev) => ({ ...prev, bannerColor: c.id }))
                    }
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
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--musey-text-secondary)]">
                <span>{t.profile.customColorLabel}:</span>
                <input
                  type="color"
                  value={customBannerHex}
                  onChange={(e) =>
                    setTheme((prev) => ({ ...prev, bannerColor: e.target.value }))
                  }
                  className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="font-mono text-[11px]">
                  {HEX_COLOR_RE.test(theme.bannerColor) ? theme.bannerColor : ''}
                </span>
              </label>

              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => {
                  setCropMode('cover');
                  fileInputRef.current?.click();
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[var(--musey-accent)]" aria-hidden="true" />
                <span>{t.profile.uploadCoverBtn}</span>
              </button>

              {theme.coverUrl ? (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => void handleRemoveCover()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--musey-danger)]/40 bg-[var(--musey-danger-soft)] px-3 text-xs font-semibold text-[var(--musey-danger)] hover:opacity-90 disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.profile.removeCoverBtn}</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Pattern */}
          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.profile.bannerPatternLabel}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {BANNER_PATTERNS.map((pat) => (
                <button
                  key={pat}
                  type="button"
                  onClick={() =>
                    setTheme((prev) => ({ ...prev, pattern: pat }))
                  }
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

          <details className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)]/60 p-3.5">
            <summary className="cursor-pointer list-none text-xs font-semibold text-[var(--musey-text-secondary)]">
              {t.common.advancedOptions} ({t.profile.patternEmojiLabel} / {t.profile.cardStyleLabel})
            </summary>
            <div className="mt-3 space-y-4">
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
                          : 'border-[var(--musey-border)] bg-[var(--musey-bg-surface)]'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              {theme.pattern !== 'none' ? (
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={`${idPrefix}-pat-opacity`}
                      className="text-xs font-semibold text-[var(--musey-text-primary)]"
                    >
                      {t.profile.patternOpacityLabel}
                    </label>
                    <span className="font-mono text-xs text-[var(--musey-text-muted)]">
                      {Math.round(patternOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    id={`${idPrefix}-pat-opacity`}
                    type="range"
                    min={0.05}
                    max={0.65}
                    step={0.05}
                    value={patternOpacity}
                    onChange={(e) =>
                      setTheme((prev) => ({
                        ...prev,
                        patternOpacity: Number.parseFloat(e.target.value),
                      }))
                    }
                    className="mt-1.5 h-1.5 w-full cursor-pointer accent-[var(--musey-accent)]"
                  />
                </div>
              ) : null}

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
                            : 'border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)]'
                        }`}
                      >
                        {t.profile.cardStyles[style]}
                      </button>
                    ),
                  )}
                </div>
              </div>
            </div>
          </details>
        </div>
      </section>

      {/* Sticky Unified Save / Discard Action Bar */}
      {isDirty ? (
        <div className="sticky bottom-3 z-20 pb-safe">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)] px-4 py-3 shadow-lg">
            <span className="text-xs font-medium text-[var(--musey-text-secondary)]">
              {t.profile.unsavedChangesNotice}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleDiscard}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-4 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.settings.discardChanges}</span>
              </button>
              <button
                type="submit"
                disabled={saving || !profile}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--musey-accent)] px-5 text-xs font-semibold text-white shadow hover:opacity-95 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>
                  {saving ? t.settings.savingChanges : t.settings.saveChanges}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cropImageSrc ? (
        <AvatarCropModal
          imageSrc={cropImageSrc}
          displayName={draftDisplayName}
          username={username.trim() || profile?.username}
          shape={cropMode === 'cover' ? 'banner' : 'circle'}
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
        ownerName={draftDisplayName}
        isOwnProfile
        onClose={() => setLightboxIdx(null)}
        onMakePrimary={async (photoId) => {
          const res = await setProfilePhotoRoleApi(photoId, 'primary');
          if (res.ok) onProfileUpdated(res.data);
        }}
        onDeletePhoto={async (photoId) => {
          const res = await deleteProfilePhotoApi(photoId);
          if (res.ok) onProfileUpdated(res.data);
        }}
        onMoveLeft={(photoId) => handleMovePhoto(photoId, -1)}
        onMoveRight={(photoId) => handleMovePhoto(photoId, 1)}
      />
    </form>
  );
}

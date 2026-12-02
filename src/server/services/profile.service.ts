import crypto from 'node:crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type {
  Locale,
  PrivacyVisibility,
  ProfilePhotoItem,
  ProfileThemeSettings,
  UpdateProfileRequestDto,
  UsernameAvailabilityDto,
  UserProfile,
} from '@/contracts';
import { getPublicSupabaseConfig } from '@/server/env';
import { createSupabaseAnonClient } from '@/server/supabase/client';
import {
  isReservedUsername,
  USERNAME_REGEX,
} from '@/server/validation/auth.schemas';

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  preferred_locale?: string | null;
  discoverable_by_username?: boolean | null;
  avatar_visibility?: string | null;
  bio_visibility?: string | null;
  birth_date?: string | null;
  birth_date_show_year?: boolean | null;
  show_bio_in_profile?: boolean | null;
  public_fallback_avatar_url?: string | null;
  last_seen_at?: string | null;
  birth_date_visibility?: string | null;
  last_seen_visibility?: string | null;
  online_visibility?: string | null;
  search_visibility?: string | null;
  first_message_visibility?: string | null;
  group_invite_visibility?: string | null;
  shared_groups_visibility?: string | null;
  profile_posts_visibility?: string | null;
  call_visibility?: string | null;
  profile_theme?: ProfileThemeSettings | null;
  created_at: string;
  updated_at: string;
}

const PROFILE_COLUMNS_V8 =
  'id, username, display_name, avatar_url, bio, preferred_locale, discoverable_by_username, avatar_visibility, bio_visibility, birth_date, birth_date_show_year, show_bio_in_profile, public_fallback_avatar_url, last_seen_at, birth_date_visibility, last_seen_visibility, online_visibility, search_visibility, first_message_visibility, group_invite_visibility, shared_groups_visibility, profile_posts_visibility, call_visibility, profile_theme, created_at, updated_at';
const PROFILE_COLUMNS_V7 =
  'id, username, display_name, avatar_url, bio, preferred_locale, discoverable_by_username, avatar_visibility, bio_visibility, birth_date, birth_date_show_year, show_bio_in_profile, public_fallback_avatar_url, last_seen_at, birth_date_visibility, last_seen_visibility, online_visibility, search_visibility, first_message_visibility, group_invite_visibility, shared_groups_visibility, profile_posts_visibility, created_at, updated_at';
const PROFILE_COLUMNS_FULL =
  'id, username, display_name, avatar_url, bio, preferred_locale, discoverable_by_username, avatar_visibility, bio_visibility, created_at, updated_at';
const PROFILE_COLUMNS_STAGE3 =
  'id, username, display_name, avatar_url, bio, preferred_locale, created_at, updated_at';
const PROFILE_COLUMNS_STAGE2 =
  'id, username, display_name, avatar_url, bio, created_at, updated_at';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function normalizeVisibility(value: string | null | undefined): PrivacyVisibility {
  if (value === 'contacts' || value === 'nobody') return value;
  return 'everyone';
}

export function mapProfileRow(
  row: ProfileRow,
  photos?: ProfilePhotoItem[],
): UserProfile {
  const locale: Locale = row.preferred_locale === 'ru' ? 'ru' : 'en';
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio ?? '',
    preferredLocale: locale,
    discoverableByUsername: row.discoverable_by_username ?? true,
    avatarVisibility: normalizeVisibility(row.avatar_visibility),
    bioVisibility: normalizeVisibility(row.bio_visibility),
    birthDate: row.birth_date ?? null,
    birthDateShowYear: row.birth_date_show_year ?? true,
    showBioInProfile: row.show_bio_in_profile ?? true,
    publicFallbackAvatarUrl: row.public_fallback_avatar_url ?? null,
    birthDateVisibility: normalizeVisibility(row.birth_date_visibility ?? 'contacts'),
    lastSeenVisibility: normalizeVisibility(row.last_seen_visibility),
    onlineVisibility: normalizeVisibility(row.online_visibility),
    searchVisibility: normalizeVisibility(row.search_visibility),
    firstMessageVisibility: normalizeVisibility(row.first_message_visibility),
    groupInviteVisibility: normalizeVisibility(row.group_invite_visibility),
    sharedGroupsVisibility: normalizeVisibility(row.shared_groups_visibility),
    profilePostsVisibility: normalizeVisibility(row.profile_posts_visibility),
    callVisibility: normalizeVisibility(row.call_visibility),
    profileTheme: row.profile_theme ?? null,
    isOnline: false,
    lastSeenAt: row.last_seen_at ?? null,
    photos,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ServiceResult<T> {
  ok: true;
  data: T;
}

export interface ServiceFailure {
  ok: false;
  code:
    | 'VALIDATION_ERROR'
    | 'USERNAME_TAKEN'
    | 'NOT_FOUND'
    | 'INTERNAL_ERROR';
  message: string;
  details?: unknown;
}

function detectImageType(buffer: Uint8Array): {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
} | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }

  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }

  return null;
}

function extractOwnAvatarStoragePath(
  avatarUrl: string | null,
  userId: string,
): string | null {
  if (!avatarUrl) return null;
  const supabaseConfig = getPublicSupabaseConfig();
  if (!supabaseConfig) return null;

  const marker = '/storage/v1/object/public/avatars/';
  const idx = avatarUrl.indexOf(marker);
  if (idx === -1) return null;

  const rawPath = avatarUrl.slice(idx + marker.length).split('?')[0] ?? '';
  const decoded = decodeURIComponent(rawPath);
  if (!decoded.startsWith(`${userId}/`)) {
    return null;
  }
  return decoded;
}

export async function checkUsernameAvailability(
  rawUsername: string,
  currentUsername?: string,
): Promise<ServiceResult<UsernameAvailabilityDto> | ServiceFailure> {
  const username = rawUsername.trim();

  if (!USERNAME_REGEX.test(username)) {
    return {
      ok: true,
      data: {
        username,
        available: false,
        reason:
          'Must be 3–32 characters using only letters, numbers, and underscores.',
      },
    };
  }

  if (isReservedUsername(username)) {
    return {
      ok: true,
      data: {
        username,
        available: false,
        reason: 'This username is reserved.',
      },
    };
  }

  if (
    currentUsername &&
    currentUsername.trim().toLowerCase() === username.toLowerCase()
  ) {
    return {
      ok: true,
      data: {
        username,
        available: true,
      },
    };
  }

  const anon = createSupabaseAnonClient();
  const { data, error } = await anon.rpc('is_username_available', {
    candidate: username,
  });

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Username availability service unavailable. Verify database migration 0001 has been applied.',
      details: error.message,
    };
  }

  return {
    ok: true,
    data: {
      username,
      available: Boolean(data),
      ...(data ? {} : { reason: 'Username is already taken.' }),
    },
  };
}

export async function listOwnProfilePhotos(
  supabase: SupabaseClient,
  userId: string,
): Promise<ProfilePhotoItem[]> {
  const { data, error } = await supabase
    .from('profile_photos')
    .select('id, url, is_primary, is_public_fallback, sort_order, created_at')
    .eq('user_id', userId)
    .order('is_primary', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(data)) return [];
  return (
    data as Array<{
      id: string;
      url: string;
      is_primary: boolean;
      is_public_fallback: boolean;
      sort_order: number;
      created_at: string;
    }>
  ).map((p) => ({
    id: p.id,
    url: p.url,
    isPrimary: p.is_primary,
    isPublicFallback: p.is_public_fallback,
    sortOrder: p.sort_order,
    createdAt: p.created_at,
  }));
}

export async function getOwnProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<UserProfile | null> {
  const v8 = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS_V8)
    .eq('id', userId)
    .maybeSingle();

  if (!v8.error) {
    if (!v8.data) return null;
    const photos = await listOwnProfilePhotos(supabase, userId);
    return mapProfileRow(v8.data as ProfileRow, photos);
  }

  if (v8.error.code === '42703') {
    const v7 = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS_V7)
      .eq('id', userId)
      .maybeSingle();

    if (!v7.error) {
      if (!v7.data) return null;
      const photos = await listOwnProfilePhotos(supabase, userId);
      return mapProfileRow(v7.data as ProfileRow, photos);
    }
  }

  // Fallback when migration 0007 / 0003 privacy columns or 0002 locale are not applied yet.
  if (v8.error.code === '42703') {
    const full = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS_FULL)
      .eq('id', userId)
      .maybeSingle();

    if (!full.error) {
      return full.data ? mapProfileRow(full.data as ProfileRow) : null;
    }

    if (full.error.code === '42703') {
      const stage3 = await supabase
        .from('profiles')
        .select(PROFILE_COLUMNS_STAGE3)
        .eq('id', userId)
        .maybeSingle();

      if (!stage3.error) {
        return stage3.data ? mapProfileRow(stage3.data as ProfileRow) : null;
      }

      if (stage3.error.code === '42703') {
        const legacy = await supabase
          .from('profiles')
          .select(PROFILE_COLUMNS_STAGE2)
          .eq('id', userId)
          .maybeSingle();

        if (legacy.error || !legacy.data) {
          return null;
        }
        return mapProfileRow(legacy.data as ProfileRow);
      }
    }
  }

  return null;
}

export async function getOrHydrateOwnProfile(
  supabase: SupabaseClient,
  user: User,
): Promise<UserProfile | null> {
  const existing = await getOwnProfile(supabase, user.id);
  if (existing) {
    return existing;
  }

  const metaUsername =
    typeof user.user_metadata?.username === 'string'
      ? user.user_metadata.username.trim()
      : '';
  const metaDisplay =
    typeof user.user_metadata?.display_name === 'string'
      ? user.user_metadata.display_name.trim()
      : '';

  if (!USERNAME_REGEX.test(metaUsername) || !metaDisplay) {
    return null;
  }

  const { data, error } = await supabase
    .from('profiles')
    .insert({
      id: user.id,
      username: metaUsername,
      display_name: metaDisplay,
    })
    .select(PROFILE_COLUMNS_STAGE2)
    .single();

  if (error || !data) {
    return null;
  }

  return mapProfileRow(data as ProfileRow);
}

export async function updateOwnProfile(
  supabase: SupabaseClient,
  userId: string,
  patch: UpdateProfileRequestDto,
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  const current = await getOwnProfile(supabase, userId);
  if (!current) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Profile not found for authenticated user.',
    };
  }

  if (patch.username !== undefined) {
    const availability = await checkUsernameAvailability(
      patch.username,
      current.username,
    );
    if (!availability.ok) {
      return availability;
    }
    if (!availability.data.available) {
      return {
        ok: false,
        code: 'USERNAME_TAKEN',
        message: availability.data.reason || 'Username is already taken.',
      };
    }
  }

  const updates: Record<string, unknown> = {};
  if (patch.username !== undefined) updates.username = patch.username.trim();
  if (patch.displayName !== undefined) {
    updates.display_name = patch.displayName.trim();
  }
  if (patch.bio !== undefined) updates.bio = patch.bio.trim();
  if (patch.preferredLocale !== undefined) {
    updates.preferred_locale = patch.preferredLocale;
  }
  if (patch.discoverableByUsername !== undefined) {
    updates.discoverable_by_username = patch.discoverableByUsername;
    if (patch.searchVisibility === undefined && !patch.discoverableByUsername) {
      updates.search_visibility = 'nobody';
    } else if (patch.searchVisibility === undefined && patch.discoverableByUsername) {
      updates.search_visibility = 'everyone';
    }
  }
  if (patch.avatarVisibility !== undefined) {
    updates.avatar_visibility = patch.avatarVisibility;
  }
  if (patch.bioVisibility !== undefined) {
    updates.bio_visibility = patch.bioVisibility;
  }
  if (patch.birthDate !== undefined) updates.birth_date = patch.birthDate;
  if (patch.birthDateShowYear !== undefined) {
    updates.birth_date_show_year = patch.birthDateShowYear;
  }
  if (patch.showBioInProfile !== undefined) {
    updates.show_bio_in_profile = patch.showBioInProfile;
  }
  if (patch.birthDateVisibility !== undefined) {
    updates.birth_date_visibility = patch.birthDateVisibility;
  }
  if (patch.lastSeenVisibility !== undefined) {
    updates.last_seen_visibility = patch.lastSeenVisibility;
  }
  if (patch.onlineVisibility !== undefined) {
    updates.online_visibility = patch.onlineVisibility;
  }
  if (patch.searchVisibility !== undefined) {
    updates.search_visibility = patch.searchVisibility;
    if (patch.discoverableByUsername === undefined) {
      updates.discoverable_by_username = patch.searchVisibility !== 'nobody';
    }
  }
  if (patch.firstMessageVisibility !== undefined) {
    updates.first_message_visibility = patch.firstMessageVisibility;
  }
  if (patch.groupInviteVisibility !== undefined) {
    updates.group_invite_visibility = patch.groupInviteVisibility;
  }
  if (patch.sharedGroupsVisibility !== undefined) {
    updates.shared_groups_visibility = patch.sharedGroupsVisibility;
  }
  if (patch.profilePostsVisibility !== undefined) {
    updates.profile_posts_visibility = patch.profilePostsVisibility;
  }
  if (patch.callVisibility !== undefined) {
    updates.call_visibility = patch.callVisibility;
  }
  if (patch.profileTheme !== undefined) {
    updates.profile_theme = patch.profileTheme;
  }

  const v8Update = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select(PROFILE_COLUMNS_V8)
    .single();

  let data = v8Update.data as ProfileRow | null;
  let error = v8Update.error;

  if (error?.code === '42703') {
    const v7Patch = { ...updates };
    delete v7Patch.call_visibility;
    delete v7Patch.profile_theme;
    const v7Update = await supabase
      .from('profiles')
      .update(v7Patch)
      .eq('id', userId)
      .select(PROFILE_COLUMNS_V7)
      .single();
    data = v7Update.data as ProfileRow | null;
    error = v7Update.error;
  }

  if (error?.code === '42703') {
    const legacyPatch: Record<string, string | boolean> = {};
    for (const k of [
      'username',
      'display_name',
      'bio',
      'preferred_locale',
      'discoverable_by_username',
      'avatar_visibility',
      'bio_visibility',
    ]) {
      const val = updates[k];
      if (typeof val === 'string' || typeof val === 'boolean') {
        legacyPatch[k] = val;
      }
    }
    const primaryUpdate = await supabase
      .from('profiles')
      .update(legacyPatch)
      .eq('id', userId)
      .select(PROFILE_COLUMNS_FULL)
      .single();
    data = primaryUpdate.data as ProfileRow | null;
    error = primaryUpdate.error;

    if (
      error?.code === '42703' &&
      !('discoverable_by_username' in legacyPatch) &&
      !('avatar_visibility' in legacyPatch) &&
      !('bio_visibility' in legacyPatch)
    ) {
      const fallback = await supabase
        .from('profiles')
        .update(legacyPatch)
        .eq('id', userId)
        .select(PROFILE_COLUMNS_STAGE3)
        .single();
      data = fallback.data as ProfileRow | null;
      error = fallback.error;
    }
  }

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        code: 'USERNAME_TAKEN',
        message: 'Username is already taken.',
      };
    }
    if (error.code === '42703') {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message:
          'Profile privacy or language columns require migrations 0002–0007 to be applied.',
        details: error.message,
      };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not update profile.',
      details: error.message,
    };
  }

  const photos = await listOwnProfilePhotos(supabase, userId);
  return {
    ok: true,
    data: mapProfileRow(data as ProfileRow, photos),
  };
}

export async function uploadOwnAvatar(
  supabase: SupabaseClient,
  userId: string,
  file: File,
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  if (file.size <= 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Avatar file is empty.',
    };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Avatar image must be 2 MB or smaller.',
    };
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const detected = detectImageType(bytes);
  if (!detected) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Unsupported image format. Upload a valid JPEG, PNG, or WebP file.',
    };
  }

  const current = await getOwnProfile(supabase, userId);
  if (!current) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Profile not found for authenticated user.',
    };
  }

  const objectPath = `${userId}/${Date.now()}-${crypto.randomUUID()}.${detected.ext}`;
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(objectPath, bytes, {
      contentType: detected.mime,
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadError) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Could not upload avatar. Verify migration 0002 (avatars bucket) is applied.',
      details: uploadError.message,
    };
  }

  const { data: urlData } = supabase.storage
    .from('avatars')
    .getPublicUrl(objectPath);

  const primaryAvatarUpdate = await supabase
    .from('profiles')
    .update({ avatar_url: urlData.publicUrl })
    .eq('id', userId)
    .select(PROFILE_COLUMNS_V7)
    .single();

  let updatedRow = primaryAvatarUpdate.data as ProfileRow | null;
  let updateError = primaryAvatarUpdate.error;

  if (updateError?.code === '42703') {
    const midFallback = await supabase
      .from('profiles')
      .update({ avatar_url: urlData.publicUrl })
      .eq('id', userId)
      .select(PROFILE_COLUMNS_FULL)
      .single();
    updatedRow = midFallback.data as ProfileRow | null;
    updateError = midFallback.error;

    if (updateError?.code === '42703') {
      const fallback = await supabase
        .from('profiles')
        .update({ avatar_url: urlData.publicUrl })
        .eq('id', userId)
        .select(PROFILE_COLUMNS_STAGE3)
        .single();
      updatedRow = fallback.data as ProfileRow | null;
      updateError = fallback.error;
    }
  }

  if (updateError) {
    await supabase.storage.from('avatars').remove([objectPath]);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not save avatar reference to profile.',
      details: updateError.message,
    };
  }

  // Record in profile_photos gallery if migration 0007 is active
  const { error: galleryErr } = await supabase
    .from('profile_photos')
    .update({ is_primary: false })
    .eq('user_id', userId)
    .eq('is_primary', true);

  if (!galleryErr) {
    await supabase.from('profile_photos').insert({
      user_id: userId,
      url: urlData.publicUrl,
      storage_path: objectPath,
      is_primary: true,
      is_public_fallback: false,
      sort_order: 0,
    });
  } else {
    const oldPath = extractOwnAvatarStoragePath(current.avatarUrl, userId);
    if (oldPath) {
      await supabase.storage.from('avatars').remove([oldPath]);
    }
  }

  const photos = await listOwnProfilePhotos(supabase, userId);
  return {
    ok: true,
    data: mapProfileRow(updatedRow as ProfileRow, photos),
  };
}

export async function uploadProfileGalleryPhoto(
  supabase: SupabaseClient,
  userId: string,
  file: File,
  mode: 'primary' | 'gallery' | 'public_fallback' = 'gallery',
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  if (mode === 'primary') {
    return uploadOwnAvatar(supabase, userId, file);
  }

  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Photo must be between 1 byte and 2 MB.',
    };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImageType(bytes);
  if (!detected) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Unsupported image format. Upload JPEG, PNG, or WebP.',
    };
  }

  const objectPath = `${userId}/${Date.now()}-${crypto.randomUUID()}.${detected.ext}`;
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(objectPath, bytes, {
      contentType: detected.mime,
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadError) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not upload profile photo.',
      details: uploadError.message,
    };
  }

  const { data: urlData } = supabase.storage
    .from('avatars')
    .getPublicUrl(objectPath);

  if (mode === 'public_fallback') {
    await supabase
      .from('profile_photos')
      .update({ is_public_fallback: false })
      .eq('user_id', userId)
      .eq('is_public_fallback', true);
    await supabase
      .from('profiles')
      .update({ public_fallback_avatar_url: urlData.publicUrl })
      .eq('id', userId);
  }

  const { error: insErr } = await supabase.from('profile_photos').insert({
    user_id: userId,
    url: urlData.publicUrl,
    storage_path: objectPath,
    is_primary: false,
    is_public_fallback: mode === 'public_fallback',
    sort_order: mode === 'public_fallback' ? 1 : 2,
  });

  if (insErr) {
    await supabase.storage.from('avatars').remove([objectPath]);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Profile photo gallery requires migration 0007.',
      details: insErr.message,
    };
  }

  const refreshed = await getOwnProfile(supabase, userId);
  if (!refreshed) {
    return { ok: false, code: 'NOT_FOUND', message: 'Profile not found.' };
  }
  return { ok: true, data: refreshed };
}

export async function updateProfilePhotoRole(
  supabase: SupabaseClient,
  userId: string,
  photoId: string,
  mode: 'primary' | 'public_fallback',
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  const { data: photoRow, error: fetchErr } = await supabase
    .from('profile_photos')
    .select('id, url')
    .eq('id', photoId)
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchErr || !photoRow) {
    return { ok: false, code: 'NOT_FOUND', message: 'Photo not found.' };
  }

  const url = (photoRow as { id: string; url: string }).url;
  if (mode === 'primary') {
    await supabase
      .from('profile_photos')
      .update({ is_primary: false })
      .eq('user_id', userId)
      .eq('is_primary', true);
    await supabase
      .from('profile_photos')
      .update({ is_primary: true })
      .eq('id', photoId)
      .eq('user_id', userId);
    await supabase
      .from('profiles')
      .update({ avatar_url: url })
      .eq('id', userId);
  } else {
    await supabase
      .from('profile_photos')
      .update({ is_public_fallback: false })
      .eq('user_id', userId)
      .eq('is_public_fallback', true);
    await supabase
      .from('profile_photos')
      .update({ is_public_fallback: true })
      .eq('id', photoId)
      .eq('user_id', userId);
    await supabase
      .from('profiles')
      .update({ public_fallback_avatar_url: url })
      .eq('id', userId);
  }

  const refreshed = await getOwnProfile(supabase, userId);
  if (!refreshed) {
    return { ok: false, code: 'NOT_FOUND', message: 'Profile not found.' };
  }
  return { ok: true, data: refreshed };
}

export async function deleteProfileGalleryPhoto(
  supabase: SupabaseClient,
  userId: string,
  photoId: string,
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  const { data: photoRow } = await supabase
    .from('profile_photos')
    .select('id, url, storage_path, is_primary, is_public_fallback')
    .eq('id', photoId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!photoRow) {
    return { ok: false, code: 'NOT_FOUND', message: 'Photo not found.' };
  }

  const row = photoRow as {
    id: string;
    url: string;
    storage_path: string;
    is_primary: boolean;
    is_public_fallback: boolean;
  };

  await supabase
    .from('profile_photos')
    .delete()
    .eq('id', photoId)
    .eq('user_id', userId);

  if (row.storage_path) {
    await supabase.storage.from('avatars').remove([row.storage_path]);
  }

  if (row.is_primary) {
    const remaining = await listOwnProfilePhotos(supabase, userId);
    const nextPrimary = remaining.find((p) => !p.isPublicFallback) ?? null;
    if (nextPrimary) {
      await supabase
        .from('profile_photos')
        .update({ is_primary: true })
        .eq('id', nextPrimary.id)
        .eq('user_id', userId);
      await supabase
        .from('profiles')
        .update({ avatar_url: nextPrimary.url })
        .eq('id', userId);
    } else {
      await supabase
        .from('profiles')
        .update({ avatar_url: null })
        .eq('id', userId);
    }
  }

  if (row.is_public_fallback) {
    await supabase
      .from('profiles')
      .update({ public_fallback_avatar_url: null })
      .eq('id', userId);
  }

  const refreshed = await getOwnProfile(supabase, userId);
  if (!refreshed) {
    return { ok: false, code: 'NOT_FOUND', message: 'Profile not found.' };
  }
  return { ok: true, data: refreshed };
}

export async function removeOwnAvatar(
  supabase: SupabaseClient,
  userId: string,
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  const current = await getOwnProfile(supabase, userId);
  if (!current) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Profile not found for authenticated user.',
    };
  }

  const oldPath = extractOwnAvatarStoragePath(current.avatarUrl, userId);

  const v7Clear = await supabase
    .from('profiles')
    .update({ avatar_url: null })
    .eq('id', userId)
    .select(PROFILE_COLUMNS_V7)
    .single();

  let data = v7Clear.data as ProfileRow | null;
  let error = v7Clear.error;

  if (error?.code === '42703') {
    const primaryClear = await supabase
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', userId)
      .select(PROFILE_COLUMNS_FULL)
      .single();
    data = primaryClear.data as ProfileRow | null;
    error = primaryClear.error;

    if (error?.code === '42703') {
      const fallback = await supabase
        .from('profiles')
        .update({ avatar_url: null })
        .eq('id', userId)
        .select(PROFILE_COLUMNS_STAGE3)
        .single();
      data = fallback.data as ProfileRow | null;
      error = fallback.error;
    }
  }

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not clear avatar from profile.',
      details: error.message,
    };
  }

  await supabase
    .from('profile_photos')
    .delete()
    .eq('user_id', userId)
    .eq('is_primary', true);

  if (oldPath) {
    await supabase.storage.from('avatars').remove([oldPath]);
  }

  const photos = await listOwnProfilePhotos(supabase, userId);
  return {
    ok: true,
    data: mapProfileRow(data as ProfileRow, photos),
  };
}

export async function reorderProfilePhotos(
  supabase: SupabaseClient,
  userId: string,
  photoIds: string[],
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  const uniqueIds = Array.from(new Set(photoIds));
  if (uniqueIds.length === 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Provide at least one photo ID to reorder.',
    };
  }

  for (let idx = 0; idx < uniqueIds.length; idx += 1) {
    const { error } = await supabase
      .from('profile_photos')
      .update({ sort_order: idx + 1 })
      .eq('id', uniqueIds[idx])
      .eq('user_id', userId);
    if (error) {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Could not reorder profile photos.',
        details: error.message,
      };
    }
  }

  const refreshed = await getOwnProfile(supabase, userId);
  if (!refreshed) {
    return { ok: false, code: 'NOT_FOUND', message: 'Profile not found.' };
  }
  return { ok: true, data: refreshed };
}

export async function uploadProfileCover(
  supabase: SupabaseClient,
  userId: string,
  file: File,
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Cover image must be between 1 byte and 2 MB.',
    };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImageType(bytes);
  if (!detected) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Unsupported image format. Upload JPEG, PNG, or WebP.',
    };
  }

  const current = await getOwnProfile(supabase, userId);
  if (!current) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Profile not found.',
    };
  }

  const objectPath = `${userId}/cover-${Date.now()}-${crypto.randomUUID()}.${detected.ext}`;
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(objectPath, bytes, {
      contentType: detected.mime,
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadError) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not upload cover image.',
      details: uploadError.message,
    };
  }

  const { data: urlData } = supabase.storage
    .from('avatars')
    .getPublicUrl(objectPath);

  const prevCoverUrl = current.profileTheme?.coverUrl ?? null;
  const nextTheme: ProfileThemeSettings = {
    bannerColor: current.profileTheme?.bannerColor ?? 'telegram',
    pattern: current.profileTheme?.pattern ?? 'sparkles',
    patternEmoji: current.profileTheme?.patternEmoji ?? '✨',
    patternOpacity: current.profileTheme?.patternOpacity ?? 0.2,
    nameColor: current.profileTheme?.nameColor ?? null,
    statusEmoji: current.profileTheme?.statusEmoji ?? null,
    firstName: current.profileTheme?.firstName ?? null,
    lastName: current.profileTheme?.lastName ?? null,
    cardStyle: current.profileTheme?.cardStyle ?? 'glass',
    coverUrl: urlData.publicUrl,
  };

  const { error: updateErr } = await supabase
    .from('profiles')
    .update({ profile_theme: nextTheme })
    .eq('id', userId);

  if (updateErr) {
    await supabase.storage.from('avatars').remove([objectPath]);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not save cover image to profile.',
      details: updateErr.message,
    };
  }

  if (prevCoverUrl) {
    const marker = '/storage/v1/object/public/avatars/';
    const idx = prevCoverUrl.indexOf(marker);
    if (idx !== -1) {
      const oldPath = prevCoverUrl.slice(idx + marker.length).split('?')[0];
      if (oldPath && oldPath !== objectPath && oldPath.startsWith(`${userId}/`)) {
        await supabase.storage.from('avatars').remove([oldPath]);
      }
    }
  }

  const refreshed = await getOwnProfile(supabase, userId);
  if (!refreshed) {
    return { ok: false, code: 'NOT_FOUND', message: 'Profile not found.' };
  }
  return { ok: true, data: refreshed };
}

export async function removeProfileCover(
  supabase: SupabaseClient,
  userId: string,
): Promise<ServiceResult<UserProfile> | ServiceFailure> {
  const current = await getOwnProfile(supabase, userId);
  if (!current) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Profile not found.',
    };
  }

  const prevCoverUrl = current.profileTheme?.coverUrl ?? null;
  const nextTheme: ProfileThemeSettings = {
    bannerColor: current.profileTheme?.bannerColor ?? 'telegram',
    pattern: current.profileTheme?.pattern ?? 'sparkles',
    patternEmoji: current.profileTheme?.patternEmoji ?? '✨',
    patternOpacity: current.profileTheme?.patternOpacity ?? 0.2,
    nameColor: current.profileTheme?.nameColor ?? null,
    statusEmoji: current.profileTheme?.statusEmoji ?? null,
    firstName: current.profileTheme?.firstName ?? null,
    lastName: current.profileTheme?.lastName ?? null,
    cardStyle: current.profileTheme?.cardStyle ?? 'glass',
    coverUrl: null,
  };

  const { error: updateErr } = await supabase
    .from('profiles')
    .update({ profile_theme: nextTheme })
    .eq('id', userId);

  if (updateErr) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not remove cover image.',
      details: updateErr.message,
    };
  }

  if (prevCoverUrl) {
    const marker = '/storage/v1/object/public/avatars/';
    const idx = prevCoverUrl.indexOf(marker);
    if (idx !== -1) {
      const oldPath = prevCoverUrl.slice(idx + marker.length).split('?')[0];
      if (oldPath && oldPath.startsWith(`${userId}/`)) {
        await supabase.storage.from('avatars').remove([oldPath]);
      }
    }
  }

  const refreshed = await getOwnProfile(supabase, userId);
  if (!refreshed) {
    return { ok: false, code: 'NOT_FOUND', message: 'Profile not found.' };
  }
  return { ok: true, data: refreshed };
}

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppearanceSettingsDto } from '@/contracts';

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettingsDto = {
  themePreset: 'liquid-dark',
  accentColor: '#5b7cfa',
  bubbleStyle: 'glass',
  chatWallpaper: {
    type: 'gradient',
    gradientId: 'aurora',
    patternId: 'doodles',
    patternOpacity: 0.16,
    blurPx: 0,
    solidColor: '#0d1322',
    customImageUrl: null,
  },
};

function mergeAppearance(
  raw: Partial<AppearanceSettingsDto> | null | undefined,
): AppearanceSettingsDto {
  return {
    themePreset: raw?.themePreset ?? DEFAULT_APPEARANCE_SETTINGS.themePreset,
    accentColor: raw?.accentColor ?? DEFAULT_APPEARANCE_SETTINGS.accentColor,
    bubbleStyle: raw?.bubbleStyle ?? DEFAULT_APPEARANCE_SETTINGS.bubbleStyle,
    chatWallpaper: {
      ...DEFAULT_APPEARANCE_SETTINGS.chatWallpaper,
      ...(raw?.chatWallpaper ?? {}),
    },
  };
}

export async function getAppearanceSettings(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ok: true; data: AppearanceSettingsDto }> {
  const { data, error } = await supabase
    .from('user_preferences')
    .select('appearance_settings')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) {
    return { ok: true, data: DEFAULT_APPEARANCE_SETTINGS };
  }

  const row = data as {
    appearance_settings?: Partial<AppearanceSettingsDto> | null;
  };
  return {
    ok: true,
    data: mergeAppearance(row.appearance_settings),
  };
}

export async function updateAppearanceSettings(
  supabase: SupabaseClient,
  userId: string,
  patch: Partial<AppearanceSettingsDto>,
): Promise<
  | { ok: true; data: AppearanceSettingsDto }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  const current = await getAppearanceSettings(supabase, userId);
  const next: AppearanceSettingsDto = {
    themePreset: patch.themePreset ?? current.data.themePreset,
    accentColor: patch.accentColor ?? current.data.accentColor,
    bubbleStyle: patch.bubbleStyle ?? current.data.bubbleStyle,
    chatWallpaper: {
      ...current.data.chatWallpaper,
      ...(patch.chatWallpaper ?? {}),
    },
  };

  const { data, error } = await supabase
    .from('user_preferences')
    .upsert(
      {
        user_id: userId,
        appearance_settings: next,
      },
      { onConflict: 'user_id' },
    )
    .select('appearance_settings')
    .single();

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Appearance settings require migration 0008.',
    };
  }

  const row = data as {
    appearance_settings?: Partial<AppearanceSettingsDto> | null;
  };
  return {
    ok: true,
    data: mergeAppearance(row.appearance_settings),
  };
}

function detectWallpaperMime(
  bytes: Uint8Array,
): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export async function uploadChatWallpaperImage(
  supabase: SupabaseClient,
  userId: string,
  file: File,
): Promise<
  | { ok: true; data: AppearanceSettingsDto }
  | { ok: false; code: 'VALIDATION_ERROR' | 'INTERNAL_ERROR'; message: string }
> {
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Wallpaper image must be between 1 byte and 5 MB.',
    };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectWallpaperMime(bytes);
  if (!detected) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Unsupported image format. Use JPEG, PNG, or WebP.',
    };
  }

  const path = `${userId}/wallpaper-${Date.now()}-${crypto.randomUUID()}.${detected.ext}`;
  const { error: uploadErr } = await supabase.storage
    .from('backgrounds')
    .upload(path, bytes, {
      contentType: detected.mime,
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadErr) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not upload wallpaper. Verify migration 0008 (backgrounds bucket).',
    };
  }

  const { data: urlData } = supabase.storage
    .from('backgrounds')
    .getPublicUrl(path);

  return updateAppearanceSettings(supabase, userId, {
    chatWallpaper: {
      ...(await getAppearanceSettings(supabase, userId)).data.chatWallpaper,
      type: 'image',
      customImageUrl: urlData.publicUrl,
    },
  });
}

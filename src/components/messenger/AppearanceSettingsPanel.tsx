'use client';

import { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Loader2,
  Palette,
  Sparkles,
} from 'lucide-react';
import type {
  AppearanceSettingsDto,
  BubbleStyle,
  ChatWallpaperPattern,
  ThemePreset,
} from '@/contracts';
import {
  ACCENT_SWATCHES,
  getPatternDataUri,
  THEME_PRESETS,
  WALLPAPER_GRADIENTS,
} from '@/client/appearance';
import { uploadChatWallpaperApi } from '@/client/api-client';
import { useI18n } from '@/i18n/I18nProvider';

interface AppearanceSettingsPanelProps {
  appearance: AppearanceSettingsDto;
  onUpdateAppearance: (next: AppearanceSettingsDto) => void;
}

const PRESET_ORDER: ThemePreset[] = [
  'liquid-dark',
  'crystal-light',
  'midnight-telegram',
  'emerald-glass',
  'sunset-accent',
];

const PATTERNS: ChatWallpaperPattern[] = [
  'none',
  'doodles',
  'geometric',
  'waves',
  'stars',
];

const BUBBLE_STYLES: BubbleStyle[] = ['glass', 'classic', 'minimal'];

export function AppearanceSettingsPanel({
  appearance,
  onUpdateAppearance,
}: AppearanceSettingsPanelProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const presetLabels: Record<ThemePreset, string> = {
    'liquid-dark': t.appearance.presets.liquidDark,
    'crystal-light': t.appearance.presets.crystalLight,
    'midnight-telegram': t.appearance.presets.midnightTelegram,
    'emerald-glass': t.appearance.presets.emeraldGlass,
    'sunset-accent': t.appearance.presets.sunsetAccent,
  };

  const patternLabels: Record<ChatWallpaperPattern, string> = {
    none: t.appearance.patterns.none,
    doodles: t.appearance.patterns.doodles,
    geometric: t.appearance.patterns.geometric,
    waves: t.appearance.patterns.waves,
    stars: t.appearance.patterns.stars,
  };

  const bubbleLabels: Record<BubbleStyle, string> = {
    glass: t.appearance.bubbles.glass,
    classic: t.appearance.bubbles.classic,
    minimal: t.appearance.bubbles.minimal,
  };

  const updateWallpaper = (
    patch: Partial<AppearanceSettingsDto['chatWallpaper']>,
  ) => {
    onUpdateAppearance({
      ...appearance,
      chatWallpaper: {
        ...appearance.chatWallpaper,
        ...patch,
      },
    });
  };

  const activeGradient =
    WALLPAPER_GRADIENTS.find(
      (g) => g.id === appearance.chatWallpaper.gradientId,
    )?.css ?? WALLPAPER_GRADIENTS[0].css;
  const patternUrl = getPatternDataUri(appearance.chatWallpaper.patternId);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--tg-border)] bg-[var(--tg-bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--tg-accent)]" />
          <h3 className="text-sm font-semibold text-[var(--tg-text-primary)]">
            {t.appearance.presetsTitle}
          </h3>
        </div>
        <p className="mt-1 text-xs text-[var(--tg-text-secondary)]">
          {t.appearance.presetsDesc}
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {PRESET_ORDER.map((presetId) => {
            const def = THEME_PRESETS[presetId];
            const active = appearance.themePreset === presetId;
            return (
              <button
                key={presetId}
                type="button"
                onClick={() =>
                  onUpdateAppearance({
                    ...appearance,
                    themePreset: presetId,
                    accentColor: def.defaultAccent,
                  })
                }
                className={`flex flex-col gap-2.5 rounded-xl border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-[var(--tg-accent)] bg-[var(--tg-accent-soft)]'
                    : 'border-[var(--tg-border)] bg-[var(--tg-bg-elevated)] hover:border-[var(--tg-border-strong)]'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <div
                    style={{ backgroundColor: def.canvasBg }}
                    className="flex h-8 w-14 items-center justify-between rounded-lg border border-[var(--tg-border-strong)] p-1.5"
                  >
                    <span
                      style={{ backgroundColor: def.bubbleInBg }}
                      className="h-2.5 w-4 rounded-sm"
                    />
                    <span
                      style={{ backgroundColor: def.defaultAccent }}
                      className="h-3 w-3 rounded-full"
                    />
                  </div>
                  {active ? (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  ) : null}
                </div>
                <span className="text-xs font-semibold text-[var(--tg-text-primary)]">
                  {presetLabels[presetId]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid gap-4 border-t border-[var(--musey-border)] pt-4 sm:grid-cols-2">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--musey-text-primary)]">
              <Palette className="h-3.5 w-3.5 text-[var(--musey-accent)]" />
              <span>{t.appearance.accentColorLabel}</span>
            </label>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {ACCENT_SWATCHES.map((hex) => {
                const selected =
                  appearance.accentColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() =>
                      onUpdateAppearance({ ...appearance, accentColor: hex })
                    }
                    style={{ backgroundColor: hex }}
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-110 ${
                      selected ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
                    }`}
                  >
                    {selected ? <Check className="h-3.5 w-3.5 text-white" /> : null}
                  </button>
                );
              })}
              <input
                type="color"
                value={appearance.accentColor}
                onChange={(e) =>
                  onUpdateAppearance({
                    ...appearance,
                    accentColor: e.target.value,
                  })
                }
                aria-label={t.appearance.accentColorLabel}
                className="h-8 w-10 cursor-pointer rounded-lg border border-[var(--musey-border)] bg-transparent"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.appearance.bubbleStyleLabel}
            </p>
            <div className="mt-2.5 flex gap-2">
              {BUBBLE_STYLES.map((styleId) => {
                const active = appearance.bubbleStyle === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() =>
                      onUpdateAppearance({ ...appearance, bubbleStyle: styleId })
                    }
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                        : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
                    }`}
                  >
                    {bubbleLabels[styleId]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--tg-border)] bg-[var(--tg-bg-surface)] p-5">
        <h3 className="text-sm font-semibold text-[var(--tg-text-primary)]">
          {t.appearance.wallpaperTitle}
        </h3>
        <p className="mt-1 text-xs text-[var(--tg-text-secondary)]">
          {t.appearance.wallpaperDesc}
        </p>

        {/* Live mini chat preview */}
        <div className="relative mt-4 h-36 overflow-hidden rounded-xl border border-[var(--tg-border-strong)] p-3">
          <div
            aria-hidden="true"
            style={{
              backgroundColor:
                appearance.chatWallpaper.type === 'solid'
                  ? appearance.chatWallpaper.solidColor
                  : 'var(--tg-bg-canvas)',
              backgroundImage:
                appearance.chatWallpaper.type === 'image' &&
                appearance.chatWallpaper.customImageUrl
                  ? `url(${appearance.chatWallpaper.customImageUrl})`
                  : appearance.chatWallpaper.type === 'gradient'
                    ? activeGradient
                    : undefined,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              filter:
                appearance.chatWallpaper.blurPx > 0
                  ? `blur(${appearance.chatWallpaper.blurPx}px)`
                  : undefined,
            }}
            className="absolute inset-0 scale-105"
          />
          {patternUrl ? (
            <div
              aria-hidden="true"
              style={{
                backgroundImage: patternUrl,
                opacity: appearance.chatWallpaper.patternOpacity,
              }}
              className="absolute inset-0 bg-repeat"
            />
          ) : null}
          <div className="relative z-10 flex h-full flex-col justify-end gap-2">
            <div className="max-w-[70%] self-start rounded-2xl rounded-bl-sm bg-[var(--tg-bubble-in)] px-3 py-2 text-xs text-[var(--tg-bubble-in-text)] shadow-xs">
              {t.appearance.previewIncoming}
            </div>
            <div
              style={{ backgroundColor: appearance.accentColor }}
              className="max-w-[70%] self-end rounded-2xl rounded-br-sm px-3 py-2 text-xs text-white shadow-xs"
            >
              {t.appearance.previewOutgoing}
            </div>
          </div>
        </div>

        {/* Wallpaper Mode */}
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              { id: 'default', label: t.appearance.wallpaperModes.default },
              { id: 'gradient', label: t.appearance.wallpaperModes.gradient },
              { id: 'solid', label: t.appearance.wallpaperModes.solid },
              { id: 'image', label: t.appearance.wallpaperModes.image },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => updateWallpaper({ type: mode.id })}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                appearance.chatWallpaper.type === mode.id
                  ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                  : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {appearance.chatWallpaper.type === 'gradient' ? (
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {WALLPAPER_GRADIENTS.map((grad) => {
              const selected =
                appearance.chatWallpaper.gradientId === grad.id;
              return (
                <button
                  key={grad.id}
                  type="button"
                  onClick={() =>
                    updateWallpaper({ type: 'gradient', gradientId: grad.id })
                  }
                  style={{ backgroundImage: grad.css }}
                  className={`flex h-12 items-end rounded-xl border p-1.5 text-[10px] font-semibold text-white ${
                    selected
                      ? 'border-[var(--musey-accent)] ring-2 ring-[var(--musey-accent)]'
                      : 'border-white/15'
                  }`}
                >
                  <span className="truncate drop-shadow">
                    {t.appearance.gradients[grad.labelKey]}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        {appearance.chatWallpaper.type === 'solid' ? (
          <div className="mt-3 flex items-center gap-3">
            <input
              type="color"
              value={appearance.chatWallpaper.solidColor}
              onChange={(e) =>
                updateWallpaper({ type: 'solid', solidColor: e.target.value })
              }
              aria-label={t.appearance.solidColorLabel}
              className="h-9 w-14 cursor-pointer rounded-xl border border-[var(--musey-border)] bg-transparent"
            />
            <span className="font-mono text-xs text-[var(--musey-text-secondary)]">
              {appearance.chatWallpaper.solidColor}
            </span>
          </div>
        ) : null}

        {appearance.chatWallpaper.type === 'image' ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="visually-hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file || uploadingBg) return;
                setUploadingBg(true);
                setUploadErr(null);
                try {
                  const res = await uploadChatWallpaperApi(file);
                  if (res.ok) {
                    onUpdateAppearance(res.data);
                  } else {
                    setUploadErr(res.error.message);
                  }
                } finally {
                  setUploadingBg(false);
                }
              }}
            />
            <button
              type="button"
              disabled={uploadingBg}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-3.5 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
            >
              {uploadingBg ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4 text-[var(--musey-accent)]" />
              )}
              <span>{t.appearance.uploadWallpaperBtn}</span>
            </button>
            {uploadErr ? (
              <span className="text-xs font-medium text-[var(--musey-danger)]">
                {uploadErr}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 border-t border-[var(--musey-border)] pt-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-[var(--musey-text-primary)]">
              {t.appearance.patternLabel}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PATTERNS.map((pat) => (
                <button
                  key={pat}
                  type="button"
                  onClick={() => updateWallpaper({ patternId: pat })}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium ${
                    appearance.chatWallpaper.patternId === pat
                      ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                      : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
                  }`}
                >
                  {patternLabels[pat]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs">
                <span className="text-[var(--musey-text-secondary)]">
                  {t.appearance.patternOpacityLabel}
                </span>
                <span className="font-mono text-[var(--musey-text-primary)]">
                  {Math.round(appearance.chatWallpaper.patternOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.02}
                value={appearance.chatWallpaper.patternOpacity}
                onChange={(e) =>
                  updateWallpaper({
                    patternOpacity: Number.parseFloat(e.target.value),
                  })
                }
                className="mt-1 w-full accent-[var(--musey-accent)]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <span className="text-[var(--musey-text-secondary)]">
                  {t.appearance.blurLabel}
                </span>
                <span className="font-mono text-[var(--musey-text-primary)]">
                  {appearance.chatWallpaper.blurPx}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={2}
                value={appearance.chatWallpaper.blurPx}
                onChange={(e) =>
                  updateWallpaper({
                    blurPx: Number.parseInt(e.target.value, 10),
                  })
                }
                className="mt-1 w-full accent-[var(--musey-accent)]"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

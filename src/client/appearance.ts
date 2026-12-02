'use client';

import type {
  AppearanceSettingsDto,
  ChatWallpaperPattern,
  ProfileBannerPattern,
  ProfileThemeSettings,
  ThemePreset,
} from '@/contracts';
import { applyColorSchemePreference } from './theme';

const APPEARANCE_STORAGE_KEY = 'musey:appearance-v7';

export interface ThemePresetDefinition {
  id: ThemePreset;
  colorScheme: 'dark' | 'light';
  defaultAccent: string;
  canvasBg: string;
  surfaceBg: string;
  elevatedBg: string;
  hoverBg: string;
  activeBg: string;
  railBg: string;
  headerBg: string;
  modalBg: string;
  badgeMutedBg: string;
  bubbleInBg: string;
  bubbleInText: string;
  bubbleOutBg: string;
  bubbleOutText: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  ambientGradient: string;
}

// All 5 saved presets retained and re-mapped onto flat Telegram design tokens
export const THEME_PRESETS: Record<ThemePreset, ThemePresetDefinition> = {
  'midnight-telegram': {
    id: 'midnight-telegram',
    colorScheme: 'dark',
    defaultAccent: '#3390ec',
    canvasBg: '#0e1621',
    surfaceBg: '#17212b',
    elevatedBg: '#202b36',
    hoverBg: 'rgba(255, 255, 255, 0.05)',
    activeBg: '#2b5278',
    railBg: '#0e1621',
    headerBg: 'rgba(23, 33, 43, 0.92)',
    modalBg: '#17212b',
    badgeMutedBg: '#3d4b59',
    bubbleInBg: '#182533',
    bubbleInText: '#f5f7fa',
    bubbleOutBg: '#2b5278',
    bubbleOutText: '#ffffff',
    textPrimary: '#f5f7fa',
    textSecondary: '#8ea1b4',
    textMuted: '#6c7f93',
    border: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.15)',
    ambientGradient: 'none',
  },
  'crystal-light': {
    id: 'crystal-light',
    colorScheme: 'light',
    defaultAccent: '#3390ec',
    canvasBg: '#e7ebf0',
    surfaceBg: '#ffffff',
    elevatedBg: '#f4f4f5',
    hoverBg: 'rgba(0, 0, 0, 0.045)',
    activeBg: 'rgba(51, 144, 236, 0.14)',
    railBg: '#f7f7f8',
    headerBg: 'rgba(255, 255, 255, 0.92)',
    modalBg: '#ffffff',
    badgeMutedBg: '#c4c9cc',
    bubbleInBg: '#ffffff',
    bubbleInText: '#0f172a',
    bubbleOutBg: '#3390ec',
    bubbleOutText: '#ffffff',
    textPrimary: '#0f172a',
    textSecondary: '#707579',
    textMuted: '#8d9398',
    border: 'rgba(0, 0, 0, 0.08)',
    borderStrong: 'rgba(0, 0, 0, 0.15)',
    ambientGradient: 'none',
  },
  'liquid-dark': {
    id: 'liquid-dark',
    colorScheme: 'dark',
    defaultAccent: '#5288c1',
    canvasBg: '#0f1117',
    surfaceBg: '#181b24',
    elevatedBg: '#222633',
    hoverBg: 'rgba(255, 255, 255, 0.055)',
    activeBg: 'rgba(82, 136, 193, 0.24)',
    railBg: '#12151d',
    headerBg: 'rgba(24, 27, 36, 0.92)',
    modalBg: '#181b24',
    badgeMutedBg: '#3b4254',
    bubbleInBg: '#1f2330',
    bubbleInText: '#f1f5f9',
    bubbleOutBg: '#3e6396',
    bubbleOutText: '#ffffff',
    textPrimary: '#f1f5f9',
    textSecondary: '#9aa4b8',
    textMuted: '#737f96',
    border: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.16)',
    ambientGradient: 'none',
  },
  'emerald-glass': {
    id: 'emerald-glass',
    colorScheme: 'dark',
    defaultAccent: '#10b981',
    canvasBg: '#091412',
    surfaceBg: '#10201d',
    elevatedBg: '#172b27',
    hoverBg: 'rgba(255, 255, 255, 0.05)',
    activeBg: 'rgba(16, 185, 129, 0.22)',
    railBg: '#0b1815',
    headerBg: 'rgba(16, 32, 29, 0.92)',
    modalBg: '#10201d',
    badgeMutedBg: '#2f4b45',
    bubbleInBg: '#152925',
    bubbleInText: '#ecfdf5',
    bubbleOutBg: '#0f6a52',
    bubbleOutText: '#ffffff',
    textPrimary: '#ecfdf5',
    textSecondary: '#9ac4b7',
    textMuted: '#6f9c8e',
    border: 'rgba(167, 243, 208, 0.09)',
    borderStrong: 'rgba(167, 243, 208, 0.18)',
    ambientGradient: 'none',
  },
  'sunset-accent': {
    id: 'sunset-accent',
    colorScheme: 'dark',
    defaultAccent: '#f97316',
    canvasBg: '#140f15',
    surfaceBg: '#1d161f',
    elevatedBg: '#281f2b',
    hoverBg: 'rgba(255, 255, 255, 0.055)',
    activeBg: 'rgba(249, 115, 22, 0.24)',
    railBg: '#161018',
    headerBg: 'rgba(29, 22, 31, 0.92)',
    modalBg: '#1d161f',
    badgeMutedBg: '#4c3a4f',
    bubbleInBg: '#251c28',
    bubbleInText: '#fff7ed',
    bubbleOutBg: '#a64d24',
    bubbleOutText: '#ffffff',
    textPrimary: '#fff7ed',
    textSecondary: '#cbb3c2',
    textMuted: '#998290',
    border: 'rgba(255, 228, 230, 0.09)',
    borderStrong: 'rgba(255, 228, 230, 0.18)',
    ambientGradient: 'none',
  },
};

export const ACCENT_SWATCHES = [
  '#3390ec',
  '#5288c1',
  '#10b981',
  '#f97316',
  '#ec4899',
  '#8b5cf6',
  '#06b6d4',
];

export const WALLPAPER_GRADIENTS: Array<{
  id: string;
  labelKey: 'aurora' | 'ocean' | 'velvet' | 'mint' | 'sunset' | 'monochrome';
  css: string;
}> = [
  {
    id: 'aurora',
    labelKey: 'aurora',
    css: 'linear-gradient(135deg, rgba(51,144,236,0.16) 0%, rgba(16,185,129,0.14) 50%, rgba(56,189,248,0.18) 100%)',
  },
  {
    id: 'ocean',
    labelKey: 'ocean',
    css: 'linear-gradient(145deg, rgba(14,165,233,0.2) 0%, rgba(30,58,138,0.26) 100%)',
  },
  {
    id: 'velvet',
    labelKey: 'velvet',
    css: 'linear-gradient(135deg, rgba(139,92,246,0.22) 0%, rgba(236,72,153,0.16) 100%)',
  },
  {
    id: 'mint',
    labelKey: 'mint',
    css: 'linear-gradient(135deg, rgba(16,185,129,0.2) 0%, rgba(20,184,166,0.14) 100%)',
  },
  {
    id: 'sunset',
    labelKey: 'sunset',
    css: 'linear-gradient(135deg, rgba(249,115,22,0.22) 0%, rgba(236,72,153,0.18) 100%)',
  },
  {
    id: 'monochrome',
    labelKey: 'monochrome',
    css: 'linear-gradient(160deg, rgba(148,163,184,0.12) 0%, rgba(51,65,85,0.16) 100%)',
  },
];

export const PROFILE_BANNER_COLORS: Array<{ id: string; css: string }> = [
  {
    id: 'indigo-glass',
    css: 'linear-gradient(135deg, #2b7fd4 0%, #3390ec 55%, #0ea5e9 100%)',
  },
  {
    id: 'ocean-blue',
    css: 'linear-gradient(135deg, #0284c7 0%, #2563eb 60%, #1e3a8a 100%)',
  },
  {
    id: 'emerald-aurora',
    css: 'linear-gradient(135deg, #059669 0%, #0d9488 55%, #0ea5e9 100%)',
  },
  {
    id: 'sunset-coral',
    css: 'linear-gradient(135deg, #f97316 0%, #ec4899 60%, #8b5cf6 100%)',
  },
  {
    id: 'crimson-velvet',
    css: 'linear-gradient(135deg, #e11d48 0%, #9333ea 100%)',
  },
  {
    id: 'graphite-silk',
    css: 'linear-gradient(135deg, #334155 0%, #0f172a 100%)',
  },
];

export const DEFAULT_APPEARANCE: AppearanceSettingsDto = {
  themePreset: 'midnight-telegram',
  accentColor: '#3390ec',
  bubbleStyle: 'classic',
  chatWallpaper: {
    type: 'default',
    gradientId: 'aurora',
    patternId: 'doodles',
    patternOpacity: 0.14,
    blurPx: 0,
    solidColor: '#0e1621',
    customImageUrl: null,
  },
};

export const PROFILE_NAME_COLORS: string[] = [
  '#3390ec',
  '#0d9488',
  '#e11d48',
  '#f97316',
  '#8b5cf6',
  '#2563eb',
];

export const DEFAULT_PROFILE_THEME: ProfileThemeSettings = {
  bannerColor: 'indigo-glass',
  pattern: 'sparkles',
  patternEmoji: '✨',
  patternOpacity: 0.42,
  nameColor: null,
  statusEmoji: null,
  coverUrl: null,
  cardStyle: 'solid',
};

export function getProfileBannerCss(bannerId?: string | null): string {
  if (bannerId && /^#[0-9a-fA-F]{6}$/.test(bannerId.trim())) {
    const clean = bannerId.trim();
    return `linear-gradient(135deg, ${clean} 0%, ${hexToRgba(clean, 0.8)} 58%, ${hexToRgba(clean, 0.56)} 100%)`;
  }
  return (
    PROFILE_BANNER_COLORS.find((b) => b.id === bannerId)?.css ??
    PROFILE_BANNER_COLORS[0].css
  );
}

export function getPatternDataUri(
  pattern: ChatWallpaperPattern | ProfileBannerPattern,
  emoji = '✨',
): string | null {
  if (pattern === 'none') return null;

  let svg = '';
  if (pattern === 'doodles' || pattern === 'sparkles') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><g fill="none" stroke="rgba(140,160,185,0.35)" stroke-width="1.3" stroke-linecap="round"><circle cx="24" cy="26" r="7"/><path d="M96 18l4 10 10 4-10 4-4 10-4-10-10-4 10-4z"/><path d="M22 98c8-10 22-10 30 0"/><rect x="92" y="96" width="20" height="14" rx="4"/><circle cx="68" cy="64" r="3" fill="rgba(140,160,185,0.28)"/></g></svg>`;
  } else if (pattern === 'geometric' || pattern === 'geometry') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><g fill="none" stroke="rgba(140,160,185,0.3)" stroke-width="1.2"><polygon points="60,10 105,35 105,85 60,110 15,85 15,35"/><circle cx="60" cy="60" r="18"/></g></svg>`;
  } else if (pattern === 'waves') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="80" viewBox="0 0 140 80"><path d="M0 40 Q 35 12, 70 40 T 140 40" fill="none" stroke="rgba(140,160,185,0.34)" stroke-width="1.5"/><path d="M0 68 Q 35 40, 70 68 T 140 68" fill="none" stroke="rgba(140,160,185,0.2)" stroke-width="1.3"/></svg>`;
  } else if (pattern === 'stars' || pattern === 'hearts' || pattern === 'music') {
    const safeChar = (emoji || '✦').slice(0, 4);
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><text x="20" y="38" font-size="18" opacity="0.45">${safeChar}</text><text x="76" y="92" font-size="16" opacity="0.35">${safeChar}</text></svg>`;
  }

  if (!svg) return null;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(51, 144, 236, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(51, 144, 236, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function readStoredAppearance(): AppearanceSettingsDto {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettingsDto>;
    return {
      themePreset: parsed.themePreset ?? DEFAULT_APPEARANCE.themePreset,
      accentColor: parsed.accentColor ?? DEFAULT_APPEARANCE.accentColor,
      bubbleStyle: parsed.bubbleStyle ?? DEFAULT_APPEARANCE.bubbleStyle,
      chatWallpaper: {
        ...DEFAULT_APPEARANCE.chatWallpaper,
        ...(parsed.chatWallpaper ?? {}),
      },
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function applyAppearanceToDocument(
  settings: AppearanceSettingsDto,
): void {
  if (typeof document === 'undefined') return;
  const preset =
    THEME_PRESETS[settings.themePreset] ?? THEME_PRESETS['midnight-telegram'];
  const root = document.documentElement;
  const accent = /^#[0-9A-Fa-f]{6}$/.test(settings.accentColor)
    ? settings.accentColor
    : preset.defaultAccent;

  root.dataset.themePreset = preset.id;
  root.dataset.bubbleStyle = settings.bubbleStyle;

  // Canonical --tg-* design tokens (Stage 4 overrides simply swap these variables)
  root.style.setProperty('--tg-bg-canvas', preset.canvasBg);
  root.style.setProperty('--tg-bg-surface', preset.surfaceBg);
  root.style.setProperty('--tg-bg-elevated', preset.elevatedBg);
  root.style.setProperty('--tg-bg-hover', preset.hoverBg);
  root.style.setProperty('--tg-bg-active', preset.activeBg);
  root.style.setProperty('--tg-bg-rail', preset.railBg);
  root.style.setProperty('--tg-bg-header', preset.headerBg);
  root.style.setProperty('--tg-bg-modal', preset.modalBg);
  root.style.setProperty('--tg-bg-badge-muted', preset.badgeMutedBg);
  root.style.setProperty('--tg-bubble-in', preset.bubbleInBg);
  root.style.setProperty('--tg-bubble-in-text', preset.bubbleInText);
  root.style.setProperty('--tg-bubble-out', preset.bubbleOutBg);
  root.style.setProperty('--tg-bubble-out-text', preset.bubbleOutText);
  root.style.setProperty('--tg-text-primary', preset.textPrimary);
  root.style.setProperty('--tg-text-secondary', preset.textSecondary);
  root.style.setProperty('--tg-text-muted', preset.textMuted);
  root.style.setProperty('--tg-border', preset.border);
  root.style.setProperty('--tg-border-strong', preset.borderStrong);

  root.style.setProperty('--tg-accent', accent);
  root.style.setProperty('--tg-accent-hover', accent);
  root.style.setProperty('--tg-accent-soft', hexToRgba(accent, 0.14));

  // Backwards-compatible aliases
  root.style.setProperty('--musey-bg-canvas', preset.canvasBg);
  root.style.setProperty('--musey-glass-bg', preset.surfaceBg);
  root.style.setProperty('--musey-glass-strong', preset.modalBg);
  root.style.setProperty('--musey-bg-surface', preset.surfaceBg);
  root.style.setProperty('--musey-bg-elevated', preset.elevatedBg);
  root.style.setProperty('--musey-bg-hover', preset.hoverBg);
  root.style.setProperty('--musey-bg-active', preset.activeBg);
  root.style.setProperty('--musey-bg-rail', preset.railBg);
  root.style.setProperty('--musey-text-primary', preset.textPrimary);
  root.style.setProperty('--musey-text-secondary', preset.textSecondary);
  root.style.setProperty('--musey-text-muted', preset.textMuted);
  root.style.setProperty('--musey-border', preset.border);
  root.style.setProperty('--musey-border-strong', preset.borderStrong);
  root.style.setProperty('--musey-ambient-bg', 'none');
  root.style.setProperty('--musey-accent', accent);
  root.style.setProperty('--musey-accent-hover', accent);
  root.style.setProperty('--musey-accent-soft', hexToRgba(accent, 0.14));

  applyColorSchemePreference(preset.colorScheme);

  try {
    window.localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify(settings),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

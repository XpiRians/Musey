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
  glassBg: string;
  glassStrongBg: string;
  surfaceBg: string;
  elevatedBg: string;
  hoverBg: string;
  activeBg: string;
  railBg: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderStrong: string;
  ambientGradient: string;
}

export const THEME_PRESETS: Record<ThemePreset, ThemePresetDefinition> = {
  'liquid-dark': {
    id: 'liquid-dark',
    colorScheme: 'dark',
    defaultAccent: '#6882ff',
    canvasBg: '#070b14',
    glassBg: 'rgba(15, 22, 38, 0.72)',
    glassStrongBg: 'rgba(18, 26, 44, 0.86)',
    surfaceBg: 'rgba(17, 23, 38, 0.82)',
    elevatedBg: 'rgba(25, 34, 56, 0.76)',
    hoverBg: 'rgba(38, 52, 84, 0.56)',
    activeBg: 'rgba(66, 92, 168, 0.34)',
    railBg: 'rgba(11, 16, 28, 0.78)',
    textPrimary: '#f1f5f9',
    textSecondary: '#a3b3cc',
    textMuted: '#7d8fa8',
    border: 'rgba(255, 255, 255, 0.11)',
    borderStrong: 'rgba(255, 255, 255, 0.2)',
    ambientGradient:
      'radial-gradient(circle at 15% 15%, rgba(99, 102, 241, 0.22), transparent 45%), radial-gradient(circle at 85% 80%, rgba(45, 212, 191, 0.15), transparent 42%)',
  },
  'crystal-light': {
    id: 'crystal-light',
    colorScheme: 'light',
    defaultAccent: '#3b57f6',
    canvasBg: '#eef3fb',
    glassBg: 'rgba(255, 255, 255, 0.72)',
    glassStrongBg: 'rgba(255, 255, 255, 0.88)',
    surfaceBg: 'rgba(255, 255, 255, 0.84)',
    elevatedBg: 'rgba(244, 247, 254, 0.86)',
    hoverBg: 'rgba(226, 234, 251, 0.72)',
    activeBg: 'rgba(59, 87, 246, 0.14)',
    railBg: 'rgba(241, 245, 253, 0.82)',
    textPrimary: '#0f172a',
    textSecondary: '#475569',
    textMuted: '#64748b',
    border: 'rgba(15, 23, 42, 0.09)',
    borderStrong: 'rgba(15, 23, 42, 0.16)',
    ambientGradient:
      'radial-gradient(circle at 18% 12%, rgba(59, 130, 246, 0.18), transparent 45%), radial-gradient(circle at 82% 88%, rgba(20, 184, 166, 0.14), transparent 45%)',
  },
  'midnight-telegram': {
    id: 'midnight-telegram',
    colorScheme: 'dark',
    defaultAccent: '#3390ec',
    canvasBg: '#0e1621',
    glassBg: 'rgba(23, 33, 43, 0.78)',
    glassStrongBg: 'rgba(24, 37, 51, 0.9)',
    surfaceBg: 'rgba(23, 33, 43, 0.88)',
    elevatedBg: 'rgba(32, 46, 62, 0.82)',
    hoverBg: 'rgba(43, 62, 82, 0.6)',
    activeBg: 'rgba(51, 144, 236, 0.25)',
    railBg: 'rgba(14, 22, 33, 0.88)',
    textPrimary: '#f5f7fa',
    textSecondary: '#8ea1b4',
    textMuted: '#6c8094',
    border: 'rgba(255, 255, 255, 0.09)',
    borderStrong: 'rgba(255, 255, 255, 0.18)',
    ambientGradient:
      'radial-gradient(circle at 20% 20%, rgba(51, 144, 236, 0.2), transparent 48%), radial-gradient(circle at 80% 75%, rgba(56, 189, 248, 0.12), transparent 45%)',
  },
  'emerald-glass': {
    id: 'emerald-glass',
    colorScheme: 'dark',
    defaultAccent: '#10b981',
    canvasBg: '#061311',
    glassBg: 'rgba(10, 30, 27, 0.74)',
    glassStrongBg: 'rgba(12, 36, 32, 0.88)',
    surfaceBg: 'rgba(11, 31, 28, 0.82)',
    elevatedBg: 'rgba(18, 46, 41, 0.78)',
    hoverBg: 'rgba(26, 66, 58, 0.56)',
    activeBg: 'rgba(16, 185, 129, 0.24)',
    railBg: 'rgba(7, 21, 19, 0.82)',
    textPrimary: '#ecfdf5',
    textSecondary: '#a7d7c8',
    textMuted: '#72a898',
    border: 'rgba(167, 243, 208, 0.12)',
    borderStrong: 'rgba(167, 243, 208, 0.22)',
    ambientGradient:
      'radial-gradient(circle at 12% 18%, rgba(16, 185, 129, 0.24), transparent 45%), radial-gradient(circle at 86% 80%, rgba(6, 182, 212, 0.16), transparent 44%)',
  },
  'sunset-accent': {
    id: 'sunset-accent',
    colorScheme: 'dark',
    defaultAccent: '#f97316',
    canvasBg: '#140c14',
    glassBg: 'rgba(32, 18, 30, 0.74)',
    glassStrongBg: 'rgba(38, 22, 36, 0.88)',
    surfaceBg: 'rgba(32, 18, 30, 0.82)',
    elevatedBg: 'rgba(48, 28, 44, 0.78)',
    hoverBg: 'rgba(70, 40, 62, 0.56)',
    activeBg: 'rgba(249, 115, 22, 0.24)',
    railBg: 'rgba(22, 12, 21, 0.82)',
    textPrimary: '#fff7ed',
    textSecondary: '#e4bccb',
    textMuted: '#b18799',
    border: 'rgba(255, 228, 230, 0.12)',
    borderStrong: 'rgba(255, 228, 230, 0.22)',
    ambientGradient:
      'radial-gradient(circle at 18% 14%, rgba(249, 115, 22, 0.24), transparent 46%), radial-gradient(circle at 84% 82%, rgba(236, 72, 153, 0.18), transparent 46%)',
  },
};

export const ACCENT_SWATCHES = [
  '#6882ff',
  '#3390ec',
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
    css: 'linear-gradient(135deg, rgba(99,102,241,0.28) 0%, rgba(16,185,129,0.2) 50%, rgba(56,189,248,0.24) 100%)',
  },
  {
    id: 'ocean',
    labelKey: 'ocean',
    css: 'linear-gradient(145deg, rgba(14,165,233,0.28) 0%, rgba(30,58,138,0.34) 100%)',
  },
  {
    id: 'velvet',
    labelKey: 'velvet',
    css: 'linear-gradient(135deg, rgba(139,92,246,0.3) 0%, rgba(236,72,153,0.22) 100%)',
  },
  {
    id: 'mint',
    labelKey: 'mint',
    css: 'linear-gradient(135deg, rgba(16,185,129,0.26) 0%, rgba(20,184,166,0.18) 100%)',
  },
  {
    id: 'sunset',
    labelKey: 'sunset',
    css: 'linear-gradient(135deg, rgba(249,115,22,0.28) 0%, rgba(236,72,153,0.24) 100%)',
  },
  {
    id: 'monochrome',
    labelKey: 'monochrome',
    css: 'linear-gradient(160deg, rgba(148,163,184,0.16) 0%, rgba(51,65,85,0.22) 100%)',
  },
];

export const PROFILE_BANNER_COLORS: Array<{ id: string; css: string }> = [
  {
    id: 'indigo-glass',
    css: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 55%, #06b6d4 100%)',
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
  themePreset: 'liquid-dark',
  accentColor: '#6882ff',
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

export const DEFAULT_PROFILE_THEME: ProfileThemeSettings = {
  bannerColor: 'indigo-glass',
  pattern: 'sparkles',
  patternEmoji: '✨',
  cardStyle: 'glass',
};

export function getProfileBannerCss(bannerId?: string | null): string {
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
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><g fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.4" stroke-linecap="round"><circle cx="24" cy="26" r="7"/><path d="M96 18l4 10 10 4-10 4-4 10-4-10-10-4 10-4z"/><path d="M22 98c8-10 22-10 30 0"/><path d="M92 96h20v14H92z" rx="4"/><circle cx="68" cy="64" r="3" fill="rgba(255,255,255,0.35)"/></g></svg>`;
  } else if (pattern === 'geometric' || pattern === 'geometry') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><g fill="none" stroke="rgba(255,255,255,0.38)" stroke-width="1.2"><polygon points="60,10 105,35 105,85 60,110 15,85 15,35"/><circle cx="60" cy="60" r="18"/></g></svg>`;
  } else if (pattern === 'waves') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="80" viewBox="0 0 140 80"><path d="M0 40 Q 35 12, 70 40 T 140 40" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="1.6"/><path d="M0 68 Q 35 40, 70 68 T 140 68" fill="none" stroke="rgba(255,255,255,0.24)" stroke-width="1.4"/></svg>`;
  } else if (pattern === 'stars' || pattern === 'hearts' || pattern === 'music') {
    const safeChar = (emoji || '✦').slice(0, 4);
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><text x="20" y="38" font-size="18" opacity="0.55">${safeChar}</text><text x="76" y="92" font-size="16" opacity="0.45">${safeChar}</text></svg>`;
  }

  if (!svg) return null;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(104, 130, 255, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(104, 130, 255, ${alpha})`;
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
    THEME_PRESETS[settings.themePreset] ?? THEME_PRESETS['liquid-dark'];
  const root = document.documentElement;
  const accent = /^#[0-9A-Fa-f]{6}$/.test(settings.accentColor)
    ? settings.accentColor
    : preset.defaultAccent;

  root.dataset.themePreset = preset.id;
  root.dataset.bubbleStyle = settings.bubbleStyle;

  root.style.setProperty('--musey-bg-canvas', preset.canvasBg);
  root.style.setProperty('--musey-glass-bg', preset.glassBg);
  root.style.setProperty('--musey-glass-strong', preset.glassStrongBg);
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
  root.style.setProperty('--musey-ambient-bg', preset.ambientGradient);

  root.style.setProperty('--musey-accent', accent);
  root.style.setProperty('--musey-accent-hover', accent);
  root.style.setProperty('--musey-accent-soft', hexToRgba(accent, 0.16));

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

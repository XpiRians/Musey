'use client';

import { useSyncExternalStore } from 'react';
import type { ThemePreference } from '@/contracts';

const STORAGE_KEY = 'color-scheme';
const SYSTEM_CONTENT = 'light dark';

export type ResolvedColorScheme = 'light' | 'dark';

export interface ColorSchemeSnapshot {
  preference: ThemePreference;
  system: ResolvedColorScheme;
  resolved: ResolvedColorScheme;
}

const SERVER_SNAPSHOT: ColorSchemeSnapshot = {
  preference: 'system',
  system: 'dark',
  resolved: 'dark',
};

let cachedSnapshot: ColorSchemeSnapshot | null = null;
const listeners = new Set<() => void>();
let externalListenersBound = false;

export function getSystemColorScheme(): ResolvedColorScheme {
  if (typeof window === 'undefined') {
    return 'dark';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function readStoredColorScheme(): ThemePreference {
  if (typeof window === 'undefined') {
    return 'system';
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // Ignore storage access errors when browser privacy settings block storage.
  }
  return 'system';
}

export function resolveColorScheme(
  preference: ThemePreference,
  systemScheme: ResolvedColorScheme,
): ResolvedColorScheme {
  return preference === 'system' ? systemScheme : preference;
}

function computeSnapshot(): ColorSchemeSnapshot {
  const preference = readStoredColorScheme();
  const system = getSystemColorScheme();
  const resolved = resolveColorScheme(preference, system);

  if (
    cachedSnapshot &&
    cachedSnapshot.preference === preference &&
    cachedSnapshot.system === system &&
    cachedSnapshot.resolved === resolved
  ) {
    return cachedSnapshot;
  }

  cachedSnapshot = { preference, system, resolved };
  return cachedSnapshot;
}

function notifyListeners(): void {
  computeSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function ensureExternalBindings(): void {
  if (externalListenersBound || typeof window === 'undefined') {
    return;
  }
  externalListenersBound = true;

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', notifyListeners);

  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) {
      const next = readStoredColorScheme();
      const meta = document.querySelector<HTMLMetaElement>(
        'meta[name="color-scheme"]',
      );
      if (meta) {
        meta.content = next === 'system' ? SYSTEM_CONTENT : next;
      }
      notifyListeners();
    }
  });
}

function subscribe(listener: () => void): () => void {
  ensureExternalBindings();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getClientSnapshot(): ColorSchemeSnapshot {
  return computeSnapshot();
}

function getServerSnapshot(): ColorSchemeSnapshot {
  return SERVER_SNAPSHOT;
}

export function useColorSchemeState(): ColorSchemeSnapshot {
  return useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
}

export function applyColorSchemePreference(preference: ThemePreference): void {
  if (typeof document === 'undefined') {
    return;
  }

  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  const content = preference === 'system' ? SYSTEM_CONTENT : preference;

  if (meta) {
    meta.content = content;
  }

  try {
    if (preference === 'system') {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, preference);
    }
  } catch {
    // Theme still applies to the active document even if persistence fails.
  }

  notifyListeners();
}

export function toggleTwoStateColorScheme(): ThemePreference {
  const systemScheme = getSystemColorScheme();
  const currentStored = readStoredColorScheme();
  const rendered = resolveColorScheme(currentStored, systemScheme);
  const target: ResolvedColorScheme = rendered === 'dark' ? 'light' : 'dark';

  // Revert to system when target matches OS preference; only persist explicit
  // override when diverging from OS at toggle time.
  const nextPreference: ThemePreference =
    target === systemScheme ? 'system' : target;

  applyColorSchemePreference(nextPreference);
  return nextPreference;
}

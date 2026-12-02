'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Shield,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { ProfilePhotoItem } from '@/contracts';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';

interface AvatarLightboxModalProps {
  open: boolean;
  photos: ProfilePhotoItem[];
  initialIndex?: number;
  ownerName: string;
  isOwnProfile?: boolean;
  onClose: () => void;
  onMakePrimary?: (photoId: string) => Promise<void>;
  onMakeFallback?: (photoId: string) => Promise<void>;
  onDeletePhoto?: (photoId: string) => Promise<void>;
}

export function AvatarLightboxModal({
  open,
  photos,
  initialIndex = 0,
  ownerName,
  isOwnProfile = false,
  onClose,
  onMakePrimary,
  onMakeFallback,
  onDeletePhoto,
}: AvatarLightboxModalProps) {
  const { locale, t } = useI18n();
  const sessionKey = open ? `${initialIndex}:${photos.length}` : 'closed';
  const [cursor, setCursor] = useState<{ key: string; index: number }>({
    key: sessionKey,
    index: initialIndex,
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const clampedInitial = Math.min(
    Math.max(initialIndex, 0),
    Math.max(0, photos.length - 1),
  );
  const index = cursor.key === sessionKey ? cursor.index : clampedInitial;

  const goPrev = useCallback(() => {
    if (photos.length <= 1) return;
    setCursor((prev) => {
      const base = prev.key === sessionKey ? prev.index : clampedInitial;
      return {
        key: sessionKey,
        index: (base - 1 + photos.length) % photos.length,
      };
    });
  }, [clampedInitial, photos.length, sessionKey]);

  const goNext = useCallback(() => {
    if (photos.length <= 1) return;
    setCursor((prev) => {
      const base = prev.key === sessionKey ? prev.index : clampedInitial;
      return {
        key: sessionKey,
        index: (base + 1) % photos.length,
      };
    });
  }, [clampedInitial, photos.length, sessionKey]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [goNext, goPrev, onClose, open]);

  if (!open || photos.length === 0) return null;

  const safeIndex = Math.min(Math.max(index, 0), photos.length - 1);
  const current = photos[safeIndex];
  const canManage = isOwnProfile && current && !current.id.startsWith('fallback-');

  const handleDownload = () => {
    if (!current) return;
    const a = document.createElement('a');
    a.href = current.url;
    a.download = `${ownerName || 'avatar'}-${safeIndex + 1}.webp`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ownerName}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartXRef.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartXRef.current;
        touchStartXRef.current = null;
        if (dx > 50) goPrev();
        else if (dx < -50) goNext();
      }}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-slate-950/92 p-4 text-white backdrop-blur-2xl sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 pt-safe">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{ownerName}</p>
          <p className="font-mono text-xs text-white/70">
            {formatText(t.profile.photoCounter, {
              current: safeIndex + 1,
              total: photos.length,
            })}
            {current.createdAt
              ? ` · ${new Date(current.createdAt).toLocaleDateString(
                  locale === 'ru' ? 'ru-RU' : 'en-US',
                )}`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            aria-label={t.chat.downloadFile}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.chat.closeLightbox}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center py-4">
        {photos.length > 1 ? (
          <button
            type="button"
            onClick={goPrev}
            aria-label={t.chat.prevPhoto}
            className="absolute left-1 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-md hover:bg-black/75 sm:left-3"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
        ) : null}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={current.url}
          alt={ownerName}
          className="max-h-full max-w-full rounded-3xl object-contain shadow-2xl ring-1 ring-white/20 musey-spring-in"
        />

        {photos.length > 1 ? (
          <button
            type="button"
            onClick={goNext}
            aria-label={t.chat.nextPhoto}
            className="absolute right-1 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-md hover:bg-black/75 sm:right-3"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 pb-safe">
        {current.isPrimary ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/40 bg-indigo-500/25 px-3 py-1.5 text-xs font-semibold text-indigo-100">
            <Star className="h-3.5 w-3.5 fill-current" />
            {t.privacy.primaryBadge}
          </span>
        ) : canManage && onMakePrimary ? (
          <button
            type="button"
            disabled={busyId === current.id}
            onClick={async () => {
              setBusyId(current.id);
              try {
                await onMakePrimary(current.id);
              } finally {
                setBusyId(null);
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-60"
          >
            {busyId === current.id ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Star className="h-3.5 w-3.5" />
            )}
            <span>{t.privacy.makePrimaryBtn}</span>
          </button>
        ) : null}

        {current.isPublicFallback ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/40 bg-teal-500/25 px-3 py-1.5 text-xs font-semibold text-teal-100">
            <Shield className="h-3.5 w-3.5" />
            {t.privacy.fallbackBadge}
          </span>
        ) : canManage && onMakeFallback ? (
          <button
            type="button"
            disabled={busyId === current.id}
            onClick={async () => {
              setBusyId(current.id);
              try {
                await onMakeFallback(current.id);
              } finally {
                setBusyId(null);
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-60"
          >
            <Shield className="h-3.5 w-3.5" />
            <span>{t.privacy.makeFallbackBtn}</span>
          </button>
        ) : null}

        {canManage && onDeletePhoto ? (
          <button
            type="button"
            disabled={busyId === current.id}
            onClick={async () => {
              setBusyId(current.id);
              try {
                await onDeletePhoto(current.id);
                if (photos.length <= 1) onClose();
              } finally {
                setBusyId(null);
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/25 px-4 text-xs font-semibold text-rose-100 hover:bg-rose-500/40 disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t.privacy.deletePhotoBtn}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { formatFileSize, type AttachmentMeta } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface MediaLightboxModalProps {
  items: AttachmentMeta[];
  initialIndex: number;
  onClose: () => void;
  onDownload: (attachment: AttachmentMeta) => void;
}

export function MediaLightboxModal({
  items,
  initialIndex,
  onClose,
  onDownload,
}: MediaLightboxModalProps) {
  const { locale, t } = useI18n();
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(0, items.length - 1)),
  );

  const current = items[index];

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft' && items.length > 1) {
        event.preventDefault();
        setIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (event.key === 'ArrowRight' && items.length > 1) {
        event.preventDefault();
        setIndex((prev) => (prev + 1) % items.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [items.length, onClose]);

  if (!current || !current.signedUrl) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.fileName}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-black/90 p-3 backdrop-blur-sm sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 text-white">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{current.fileName}</p>
          <p className="font-mono text-xs text-white/70">
            {formatFileSize(current.byteSize, locale)}
            {items.length > 1 ? ` · ${index + 1} / ${items.length}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onDownload(current)}
            aria-label={t.chat.downloadFile}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t.chat.downloadFile}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.chat.closeLightbox}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center py-4">
        {items.length > 1 ? (
          <button
            type="button"
            onClick={() =>
              setIndex((prev) => (prev - 1 + items.length) % items.length)
            }
            aria-label={t.chat.prevPhoto}
            className="absolute left-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
        ) : null}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={current.signedUrl}
          alt={current.fileName}
          className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
        />

        {items.length > 1 ? (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev + 1) % items.length)}
            aria-label={t.chat.nextPhoto}
            className="absolute right-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

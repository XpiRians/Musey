'use client';

import { useState } from 'react';
import { Download, FileClock, FileText, Maximize2 } from 'lucide-react';
import {
  extractFileExtension,
  formatFileSize,
  type AttachmentMeta,
} from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';
import { VideoNotePlayer } from './VideoNotePlayer';
import {
  VoiceMessagePlayer,
  type ActiveVoicePlaybackControl,
} from './VoiceMessagePlayer';

interface MessageAttachmentViewProps {
  attachment: AttachmentMeta;
  isOwn: boolean;
  compactTimestamp?: React.ReactNode;
  onOpenLightbox: (attachment: AttachmentMeta) => void;
  onDownload: (attachment: AttachmentMeta) => void;
  onVoicePlaybackChange?: (control: ActiveVoicePlaybackControl | null) => void;
}

export function MessageAttachmentView({
  attachment,
  isOwn,
  compactTimestamp,
  onOpenLightbox,
  onDownload,
  onVoicePlaybackChange,
}: MessageAttachmentViewProps) {
  const { locale, t } = useI18n();
  const [mediaLoadFailed, setMediaLoadFailed] = useState(false);

  const isExpired =
    attachment.status === 'expired' ||
    attachment.deletedFromStorageAt !== null ||
    !attachment.signedUrl ||
    mediaLoadFailed;

  if (isExpired) {
    return (
      <div
        className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
          isOwn
            ? 'border-white/25 bg-white/10 text-white/90'
            : 'border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
        }`}
      >
        <FileClock className="mt-0.5 h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold">{t.chat.expiredTitle}</p>
          <p className="truncate opacity-80">{attachment.fileName}</p>
          <p className="mt-0.5 text-[11px] opacity-75">{t.chat.expiredDesc}</p>
        </div>
      </div>
    );
  }

  if (attachment.kind === 'image') {
    return (
      <div className="group relative overflow-hidden rounded-xl border border-black/10 bg-black/20">
        <button
          type="button"
          onClick={() => onOpenLightbox(attachment)}
          aria-label={t.chat.openPhoto}
          className="block w-full cursor-zoom-in overflow-hidden focus-visible:outline-2"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={attachment.signedUrl!}
            alt={attachment.fileName}
            loading="lazy"
            onError={() => setMediaLoadFailed(true)}
            className="max-h-72 w-full object-cover transition-transform duration-200 group-hover:scale-[1.01]"
          />
        </button>

        <div className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100">
          <button
            type="button"
            onClick={() => onOpenLightbox(attachment)}
            aria-label={t.chat.openPhoto}
            className="pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 text-white hover:bg-black/85"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDownload(attachment)}
            aria-label={t.chat.downloadFile}
            className="pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 text-white hover:bg-black/85"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {compactTimestamp ? (
          <div className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white backdrop-blur-sm">
            {compactTimestamp}
          </div>
        ) : null}
      </div>
    );
  }

  if (attachment.kind === 'video') {
    return (
      <div className="overflow-hidden rounded-xl border border-black/15 bg-black/85">
        <video
          src={attachment.signedUrl!}
          controls
          playsInline
          preload="metadata"
          onError={() => setMediaLoadFailed(true)}
          className="max-h-72 w-full bg-black"
        />
        <div
          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
            isOwn
              ? 'bg-black/25 text-white/90'
              : 'bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)]'
          }`}
        >
          <span className="truncate font-medium">
            {attachment.fileName} · {formatFileSize(attachment.byteSize, locale)}
          </span>
          <button
            type="button"
            onClick={() => onDownload(attachment)}
            aria-label={t.chat.downloadFile}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-black/15"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  if (attachment.kind === 'video_note') {
    return (
      <VideoNotePlayer
        attachment={attachment}
        compactTimestamp={compactTimestamp}
        onPlaybackChange={onVoicePlaybackChange}
      />
    );
  }

  if (attachment.kind === 'voice') {
    return (
      <VoiceMessagePlayer
        attachment={attachment}
        isOwn={isOwn}
        onDownload={onDownload}
        onPlaybackChange={onVoicePlaybackChange}
      />
    );
  }

  const ext = extractFileExtension(attachment.fileName).toUpperCase() || 'FILE';

  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
        isOwn
          ? 'border-white/25 bg-white/15 text-white'
          : 'border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-primary)]'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl font-mono text-[9px] font-bold ${
            isOwn
              ? 'bg-white/20 text-white'
              : 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
          }`}
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{ext.slice(0, 4)}</span>
        </div>

        <div className="min-w-0">
          <p className="truncate text-xs font-semibold">{attachment.fileName}</p>
          <p
            className={`font-mono text-[11px] ${
              isOwn ? 'text-white/80' : 'text-[var(--musey-text-muted)]'
            }`}
          >
            {ext} · {formatFileSize(attachment.byteSize, locale)}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onDownload(attachment)}
        aria-label={t.chat.downloadFile}
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]'
        }`}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { formatDurationMs, type AttachmentMeta } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface VideoNotePlayerProps {
  attachment: AttachmentMeta;
  onDownload?: (attachment: AttachmentMeta) => void;
}

const COMPACT_SIZE = 196;
const EXPANDED_SIZE = 272;

export function VideoNotePlayer({
  attachment,
  onDownload,
}: VideoNotePlayerProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(
    attachment.durationMs ? attachment.durationMs / 1000 : 0,
  );
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    const handleTime = () => {
      const dur = Number.isFinite(vid.duration) && vid.duration > 0
        ? vid.duration
        : durationSec || 1;
      setCurrentSec(vid.currentTime);
      setProgress(Math.min(1, vid.currentTime / dur));
    };

    const handleMeta = () => {
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        setDurationSec(vid.duration);
      }
    };

    vid.addEventListener('timeupdate', handleTime);
    vid.addEventListener('loadedmetadata', handleMeta);
    return () => {
      vid.removeEventListener('timeupdate', handleTime);
      vid.removeEventListener('loadedmetadata', handleMeta);
    };
  }, [durationSec]);

  if (!attachment.signedUrl || loadFailed) {
    return (
      <div className="flex h-36 w-36 items-center justify-center rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] p-4 text-center text-xs text-[var(--musey-text-muted)]">
        {t.chat.expiredTitle}
      </div>
    );
  }

  const size = expanded ? EXPANDED_SIZE : COMPACT_SIZE;
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - progress);

  const handleCircleClick = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!expanded) {
      setExpanded(true);
      setMuted(false);
      vid.muted = false;
      vid.currentTime = 0;
      void vid.play().catch(() => {});
      setPaused(false);
      return;
    }

    if (vid.paused) {
      void vid.play().catch(() => {});
      setPaused(false);
    } else {
      vid.pause();
      setPaused(true);
    }
  };

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div
        style={{ width: size, height: size }}
        className="relative flex items-center justify-center transition-[width,height] duration-300 ease-out"
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="pointer-events-none absolute inset-0 -rotate-90"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="3.5"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--musey-accent)"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        </svg>

        <button
          type="button"
          onClick={handleCircleClick}
          aria-label={t.chat.videoNoteLabel}
          className="group relative h-[calc(100%-10px)] w-[calc(100%-10px)] overflow-hidden rounded-full bg-black shadow-xl ring-1 ring-white/20"
        >
          <video
            ref={videoRef}
            src={attachment.signedUrl}
            autoPlay
            loop={!expanded}
            muted={muted}
            playsInline
            onEnded={() => {
              if (expanded) {
                setPaused(true);
                setExpanded(false);
                setMuted(true);
              }
            }}
            onError={() => setLoadFailed(true)}
            className="h-full w-full object-cover"
          />

          <span className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
            {formatDurationMs(
              Math.round((expanded ? currentSec : durationSec || currentSec) * 1000),
            )}
          </span>

          {paused ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 text-white">
              <Play className="h-8 w-8 fill-current" aria-hidden="true" />
            </span>
          ) : null}
        </button>

        {expanded ? (
          <div className="absolute -bottom-2 right-1 flex items-center gap-1 rounded-full border border-white/20 bg-black/75 p-1 text-white shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const vid = videoRef.current;
                if (!vid) return;
                const nextMuted = !muted;
                vid.muted = nextMuted;
                setMuted(nextMuted);
              }}
              aria-label={muted ? t.calls.speakerOn : t.calls.speakerOff}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const vid = videoRef.current;
                if (!vid) return;
                if (vid.paused) {
                  void vid.play().catch(() => {});
                  setPaused(false);
                } else {
                  vid.pause();
                  setPaused(true);
                }
              }}
              aria-label={paused ? t.chat.playVoice : t.chat.pauseVoice}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"
            >
              {paused ? (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            {onDownload ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownload(attachment);
                }}
                aria-label={t.chat.downloadFile}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {expanded && durationSec > 0 ? (
        <input
          type="range"
          min={0}
          max={durationSec}
          step={0.1}
          value={Math.min(currentSec, durationSec)}
          onChange={(e) => {
            const vid = videoRef.current;
            const next = Number.parseFloat(e.target.value);
            if (vid && Number.isFinite(next)) {
              vid.currentTime = next;
              setCurrentSec(next);
            }
          }}
          aria-label={t.chat.videoNoteSeekAria}
          className="h-1.5 w-44 cursor-pointer accent-[var(--musey-accent)]"
        />
      ) : null}
    </div>
  );
}

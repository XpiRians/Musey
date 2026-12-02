'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, VolumeX } from 'lucide-react';
import { formatDurationMs, type AttachmentMeta } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface VideoNotePlayerProps {
  attachment: AttachmentMeta;
  compactTimestamp?: React.ReactNode;
}

const VIDEO_NOTE_PLAY_START = 'musey:video-note-play-start';

export function VideoNotePlayer({
  attachment,
  compactTimestamp,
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
    const onOtherStart = (e: Event) => {
      const targetId = (e as CustomEvent<string>).detail;
      if (targetId !== attachment.id && videoRef.current) {
        videoRef.current.muted = true;
        setMuted(true);
        setExpanded(false);
        setPaused(false);
        void videoRef.current.play().catch(() => {});
      }
    };
    window.addEventListener(VIDEO_NOTE_PLAY_START, onOtherStart);
    return () => window.removeEventListener(VIDEO_NOTE_PLAY_START, onOtherStart);
  }, [attachment.id]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    const handleTime = () => {
      const dur =
        Number.isFinite(vid.duration) && vid.duration > 0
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
      <div className="flex h-[220px] w-[220px] items-center justify-center rounded-full bg-black/50 p-4 text-center text-xs text-white/75 sm:h-[240px] sm:w-[240px]">
        {t.chat.expiredTitle}
      </div>
    );
  }

  const ringViewSize = 240;
  const r = 115;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - (expanded ? progress : 0));
  const remainingSec = Math.max(0, (durationSec || 0) - currentSec);

  const handleCircleClick = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!expanded) {
      window.dispatchEvent(
        new CustomEvent(VIDEO_NOTE_PLAY_START, { detail: attachment.id }),
      );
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
    <div className="relative inline-flex flex-col items-center">
      <div
        className={`relative flex h-[220px] w-[220px] items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:h-[240px] sm:w-[240px] ${
          expanded ? 'z-10 scale-[1.08]' : 'scale-100'
        }`}
      >
        {expanded ? (
          <svg
            viewBox={`0 0 ${ringViewSize} ${ringViewSize}`}
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90 drop-shadow"
          >
            <circle
              cx={ringViewSize / 2}
              cy={ringViewSize / 2}
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="4"
            />
            <circle
              cx={ringViewSize / 2}
              cy={ringViewSize / 2}
              r={r}
              fill="none"
              stroke="var(--musey-accent)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
            />
          </svg>
        ) : null}

        <button
          type="button"
          onClick={handleCircleClick}
          aria-label={
            expanded
              ? paused
                ? t.chat.playVoice
                : t.chat.pauseVoice
              : t.chat.tapToUnmute
          }
          className="group relative h-[calc(100%-10px)] w-[calc(100%-10px)] overflow-hidden rounded-full bg-black shadow-xl ring-1 ring-white/15 focus-visible:outline-2"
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
                setPaused(false);
                setExpanded(false);
                setMuted(true);
                const vid = videoRef.current;
                if (vid) {
                  vid.muted = true;
                  vid.currentTime = 0;
                  void vid.play().catch(() => {});
                }
              }
            }}
            onError={() => setLoadFailed(true)}
            className="h-full w-full object-cover"
          />

          {paused ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 text-white">
              <Play className="h-9 w-9 fill-current" aria-hidden="true" />
            </span>
          ) : null}
        </button>

        <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
          {!expanded ? (
            <VolumeX className="h-3 w-3 opacity-90" aria-hidden="true" />
          ) : null}
          <span>
            {expanded
              ? `-${formatDurationMs(Math.round(remainingSec * 1000))}`
              : formatDurationMs(Math.round((durationSec || currentSec) * 1000))}
          </span>
        </span>

        {compactTimestamp ? (
          <div className="pointer-events-none absolute right-1 bottom-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white backdrop-blur-sm">
            {compactTimestamp}
          </div>
        ) : null}
      </div>
    </div>
  );
}

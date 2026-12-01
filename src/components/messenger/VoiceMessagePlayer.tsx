'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import { formatDurationMs, type AttachmentMeta } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface VoiceMessagePlayerProps {
  attachment: AttachmentMeta;
  isOwn: boolean;
  onDownload?: (attachment: AttachmentMeta) => void;
}

const DEFAULT_WAVEFORM = [
  24, 48, 36, 68, 84, 52, 74, 40, 62, 92, 58, 34, 72, 80, 46, 64, 38, 54, 78,
  44, 60, 32, 48, 28,
];

export function VoiceMessagePlayer({
  attachment,
  isOwn,
  onDownload,
}: VoiceMessagePlayerProps) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(attachment.durationMs ?? 0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      setCurrentMs(Math.round(audio.currentTime * 1000));
    };

    const handleLoadedMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationMs(Math.round(audio.duration * 1000));
      }
    };

    const handleEnded = () => {
      setPlaying(false);
      setCurrentMs(0);
    };

    const handlePause = () => {
      setPlaying(false);
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMeta);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('pause', handlePause);

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMeta);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('pause', handlePause);
    };
  }, []);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !attachment.signedUrl) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const handleSeek = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio) return;
    const totalSec =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : durationMs / 1000;
    if (!totalSec || totalSec <= 0) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / rect.width),
    );
    audio.currentTime = ratio * totalSec;
    setCurrentMs(Math.round(audio.currentTime * 1000));
  };

  const bars =
    attachment.waveform && attachment.waveform.length >= 8
      ? attachment.waveform
      : DEFAULT_WAVEFORM;

  const totalDisplayMs = durationMs || attachment.durationMs || 0;
  const progressRatio =
    totalDisplayMs > 0 ? Math.min(1, currentMs / totalDisplayMs) : 0;

  return (
    <div className="flex min-w-[210px] items-center gap-2.5 sm:min-w-[240px]">
      {attachment.signedUrl ? (
        <audio
          ref={audioRef}
          src={attachment.signedUrl}
          preload="metadata"
          aria-label={t.chat.voiceMessageLabel}
        />
      ) : null}

      <button
        type="button"
        onClick={() => void togglePlay()}
        disabled={!attachment.signedUrl}
        aria-label={playing ? t.chat.pauseVoice : t.chat.playVoice}
        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-[var(--musey-accent)] text-white hover:bg-[var(--musey-accent-hover)]'
        }`}
      >
        {playing ? (
          <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
        ) : (
          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div
          role="slider"
          tabIndex={0}
          aria-label={t.chat.voiceMessageLabel}
          aria-valuemin={0}
          aria-valuemax={Math.max(1, Math.round(totalDisplayMs / 1000))}
          aria-valuenow={Math.round(currentMs / 1000)}
          onClick={handleSeek}
          onKeyDown={(e) => {
            const audio = audioRef.current;
            if (!audio) return;
            if (e.key === 'ArrowRight') {
              audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 2);
            } else if (e.key === 'ArrowLeft') {
              audio.currentTime = Math.max(0, audio.currentTime - 2);
            }
          }}
          className="flex h-7 cursor-pointer items-center gap-[3px] py-1"
        >
          {bars.map((peak, idx) => {
            const threshold = (idx + 1) / bars.length;
            const active = playing
              ? threshold <= progressRatio
              : currentMs > 0 && threshold <= progressRatio;
            const heightPct = Math.max(22, Math.min(100, peak));
            return (
              <span
                key={idx}
                style={{ height: `${heightPct}%` }}
                className={`w-1 flex-1 rounded-full transition-colors ${
                  isOwn
                    ? active
                      ? 'bg-white'
                      : 'bg-white/40'
                    : active
                      ? 'bg-[var(--musey-accent)]'
                      : 'bg-[var(--musey-border-strong)]'
                }`}
              />
            );
          })}
        </div>

        <div
          className={`flex items-center justify-between font-mono text-[10px] ${
            isOwn ? 'text-white/80' : 'text-[var(--musey-text-muted)]'
          }`}
        >
          <span>
            {playing || currentMs > 0
              ? formatDurationMs(currentMs)
              : formatDurationMs(totalDisplayMs)}
          </span>
          {onDownload ? (
            <button
              type="button"
              onClick={() => onDownload(attachment)}
              aria-label={t.chat.downloadFile}
              className={`inline-flex items-center gap-1 rounded px-1 py-0.5 hover:underline ${
                isOwn
                  ? 'text-white/85 hover:text-white'
                  : 'text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]'
              }`}
            >
              <Download className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

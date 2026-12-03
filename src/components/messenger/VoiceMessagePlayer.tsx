'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import { formatDurationMs, type AttachmentMeta } from '@/contracts';
import {
  AUDIO_DEVICES_CHANGED_EVENT,
  applyAudioOutputSink,
} from '@/client/audio-devices';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';

export type VoicePlaybackSpeed = 0.5 | 1 | 1.5 | 2 | 2.5;

const VOICE_SPEED_STORAGE_KEY = 'musey:voice-speed';
const VOICE_LISTENED_STORAGE_KEY = 'musey:listened-voices';
export const VOICE_SPEED_OPTIONS: VoicePlaybackSpeed[] = [0.5, 1, 1.5, 2, 2.5];
const VOICE_SPEED_SEQUENCE: VoicePlaybackSpeed[] = [1, 1.5, 2, 2.5, 0.5];
export const VOICE_SPEED_EVENT = 'musey:voice-speed-change';
const VOICE_PLAY_START_EVENT = 'musey:voice-play-start';

function readListenedVoiceSet(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(VOICE_LISTENED_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr)) {
      return new Set(arr.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // Ignore storage read restrictions.
  }
  return new Set();
}

function markVoiceListened(attachmentId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const set = readListenedVoiceSet();
    if (set.has(attachmentId)) return;
    set.add(attachmentId);
    const trimmed = Array.from(set).slice(-500);
    window.localStorage.setItem(
      VOICE_LISTENED_STORAGE_KEY,
      JSON.stringify(trimmed),
    );
  } catch {
    // Ignore storage write restrictions.
  }
}

export function readStoredVoiceSpeed(): VoicePlaybackSpeed {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = window.localStorage.getItem(VOICE_SPEED_STORAGE_KEY);
    const num = Number(raw);
    if (num === 0.5 || num === 1 || num === 1.5 || num === 2 || num === 2.5) {
      return num;
    }
  } catch {
    // Ignore storage read restrictions.
  }
  return 1;
}

export function setStoredVoiceSpeed(next: VoicePlaybackSpeed): VoicePlaybackSpeed {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(VOICE_SPEED_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage write restrictions.
    }
    window.dispatchEvent(new CustomEvent(VOICE_SPEED_EVENT, { detail: next }));
  }
  return next;
}

export function cycleStoredVoiceSpeed(current: VoicePlaybackSpeed): VoicePlaybackSpeed {
  const idx = VOICE_SPEED_SEQUENCE.indexOf(current);
  const next = VOICE_SPEED_SEQUENCE[(idx + 1) % VOICE_SPEED_SEQUENCE.length] ?? 1;
  return setStoredVoiceSpeed(next);
}

export interface ActiveVoicePlaybackControl {
  attachmentId: string;
  messageId?: string;
  conversationId?: string;
  kind?: 'voice' | 'video_note';
  senderLabel?: string;
  playing: boolean;
  currentMs: number;
  durationMs: number;
  speed: VoicePlaybackSpeed;
  togglePlay: () => void;
  setSpeed?: (rate: VoicePlaybackSpeed) => void;
  cycleSpeed: () => void;
  seekRatio: (ratio: number) => void;
  close: () => void;
}

interface VoiceMessagePlayerProps {
  attachment: AttachmentMeta;
  isOwn: boolean;
  onDownload?: (attachment: AttachmentMeta) => void;
  onPlaybackChange?: (control: ActiveVoicePlaybackControl | null) => void;
}

const DEFAULT_WAVEFORM = [
  24, 48, 36, 68, 84, 52, 74, 40, 62, 92, 58, 34, 72, 80, 46, 64, 38, 54, 78,
  44, 60, 32, 48, 28,
];

export function VoiceMessagePlayer({
  attachment,
  isOwn,
  onDownload,
  onPlaybackChange,
}: VoiceMessagePlayerProps) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [isListened, setIsListened] = useState<boolean>(
    () => isOwn || readListenedVoiceSet().has(attachment.id),
  );
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(attachment.durationMs ?? 0);
  const [speed, setSpeed] = useState<VoicePlaybackSpeed>(() =>
    readStoredVoiceSpeed(),
  );

  const onPlaybackChangeRef = useRef(onPlaybackChange);
  useEffect(() => {
    onPlaybackChangeRef.current = onPlaybackChange;
  }, [onPlaybackChange]);

  const applyRate = useCallback((rate: VoicePlaybackSpeed) => {
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = rate;
    }
  }, []);

  useEffect(() => {
    applyRate(speed);
  }, [applyRate, speed]);

  useEffect(() => {
    const syncSink = () => {
      if (audioRef.current) {
        void applyAudioOutputSink(audioRef.current);
      }
    };
    syncSink();
    window.addEventListener(AUDIO_DEVICES_CHANGED_EVENT, syncSink);
    return () => {
      window.removeEventListener(AUDIO_DEVICES_CHANGED_EVENT, syncSink);
    };
  }, []);

  useEffect(() => {
    const onSpeedEvent = (e: Event) => {
      const next = (e as CustomEvent<VoicePlaybackSpeed>).detail;
      if (
        next === 0.5 ||
        next === 1 ||
        next === 1.5 ||
        next === 2 ||
        next === 2.5
      ) {
        setSpeed(next);
        applyRate(next);
      }
    };

    const onOtherVoiceStart = (e: Event) => {
      const startedId = (e as CustomEvent<string>).detail;
      if (startedId !== attachment.id && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
        setHasStarted(false);
      }
    };

    window.addEventListener(VOICE_SPEED_EVENT, onSpeedEvent);
    window.addEventListener(VOICE_PLAY_START_EVENT, onOtherVoiceStart);
    return () => {
      window.removeEventListener(VOICE_SPEED_EVENT, onSpeedEvent);
      window.removeEventListener(VOICE_PLAY_START_EVENT, onOtherVoiceStart);
    };
  }, [applyRate, attachment.id]);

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
      audio.playbackRate = readStoredVoiceSpeed();
    };

    const handleEnded = () => {
      setPlaying(false);
      setHasStarted(false);
      setCurrentMs(0);
      onPlaybackChangeRef.current?.(null);
      window.dispatchEvent(
        new CustomEvent('musey:voice-ended', { detail: attachment.id }),
      );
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
  }, [attachment.id]);

  const seekByRatio = useCallback(
    (ratio: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const totalSec =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : durationMs / 1000;
      if (!totalSec || totalSec <= 0) return;
      const clamped = Math.min(1, Math.max(0, ratio));
      audio.currentTime = clamped * totalSec;
      setCurrentMs(Math.round(audio.currentTime * 1000));
    },
    [durationMs],
  );

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !attachment.signedUrl) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      window.dispatchEvent(
        new CustomEvent(VOICE_PLAY_START_EVENT, { detail: attachment.id }),
      );
      audio.playbackRate = readStoredVoiceSpeed();
      if (audio.ended || (currentMs === 0 && audio.currentTime > 0.05)) {
        audio.currentTime = 0;
      }
      // Wait for enough buffered audio before play() so first milliseconds do not clip
      if (audio.readyState < 3) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            audio.removeEventListener('canplay', finish);
            audio.removeEventListener('canplaythrough', finish);
            audio.removeEventListener('error', finish);
            window.clearTimeout(timer);
            resolve();
          };
          const timer = window.setTimeout(finish, 900);
          audio.addEventListener('canplay', finish, { once: true });
          audio.addEventListener('canplaythrough', finish, { once: true });
          audio.addEventListener('error', finish, { once: true });
          try {
            audio.load();
          } catch {
            // Ignore browsers where reload is implicit.
          }
        });
      }
      try {
        await applyAudioOutputSink(audio);
        await audio.play();
        setPlaying(true);
        setHasStarted(true);
        if (!isListened) {
          setIsListened(true);
          markVoiceListened(attachment.id);
        }
      } catch {
        setPlaying(false);
      }
    }
  }, [attachment.id, attachment.signedUrl, currentMs, isListened, playing]);

  const togglePlayRef = useRef(togglePlay);
  useEffect(() => {
    togglePlayRef.current = togglePlay;
  }, [togglePlay]);

  useEffect(() => {
    const onTriggerPlay = (e: Event) => {
      if ((e as CustomEvent<string>).detail === attachment.id) {
        void togglePlayRef.current();
      }
    };
    window.addEventListener('musey:voice-trigger-play', onTriggerPlay);
    return () =>
      window.removeEventListener('musey:voice-trigger-play', onTriggerPlay);
  }, [attachment.id]);

  const closeActivePlayer = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setPlaying(false);
    setHasStarted(false);
    setCurrentMs(0);
    onPlaybackChangeRef.current?.(null);
  }, []);

  const handleCycleSpeed = useCallback(() => {
    const next = cycleStoredVoiceSpeed(speed);
    setSpeed(next);
    applyRate(next);
  }, [applyRate, speed]);

  const handleSetSpeed = useCallback(
    (rate: VoicePlaybackSpeed) => {
      const next = setStoredVoiceSpeed(rate);
      setSpeed(next);
      applyRate(next);
    },
    [applyRate],
  );

  useEffect(() => {
    if (!hasStarted && !playing) return;
    const totalDisplayMs = durationMs || attachment.durationMs || 0;
    onPlaybackChangeRef.current?.({
      attachmentId: attachment.id,
      kind: 'voice',
      playing,
      currentMs,
      durationMs: totalDisplayMs,
      speed,
      togglePlay: () => void togglePlay(),
      setSpeed: handleSetSpeed,
      cycleSpeed: handleCycleSpeed,
      seekRatio: seekByRatio,
      close: closeActivePlayer,
    });
  }, [
    attachment.durationMs,
    attachment.id,
    closeActivePlayer,
    currentMs,
    durationMs,
    handleCycleSpeed,
    handleSetSpeed,
    hasStarted,
    playing,
    seekByRatio,
    speed,
    togglePlay,
  ]);

  const scrubPointer = (clientX: number) => {
    const el = waveRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    seekByRatio((clientX - rect.left) / rect.width);
  };

  const bars =
    attachment.waveform && attachment.waveform.length >= 8
      ? attachment.waveform
      : DEFAULT_WAVEFORM;

  const totalDisplayMs = durationMs || attachment.durationMs || 0;
  const progressRatio =
    totalDisplayMs > 0 ? Math.min(1, currentMs / totalDisplayMs) : 0;

  return (
    <div className="flex min-w-[218px] items-center gap-2.5 sm:min-w-[252px]">
      {attachment.signedUrl ? (
        <audio
          ref={audioRef}
          src={attachment.signedUrl}
          preload="auto"
          aria-label={t.chat.voiceMessageLabel}
        />
      ) : null}

      <button
        type="button"
        onClick={() => void togglePlay()}
        disabled={!attachment.signedUrl}
        aria-label={playing ? t.chat.pauseVoice : t.chat.playVoice}
        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 ${
          isOwn
            ? 'bg-white text-[var(--musey-accent)] shadow-sm'
            : 'bg-[var(--musey-accent)] text-white shadow-sm'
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
          ref={waveRef}
          role="slider"
          tabIndex={0}
          aria-label={t.chat.voiceMessageLabel}
          aria-valuemin={0}
          aria-valuemax={Math.max(1, Math.round(totalDisplayMs / 1000))}
          aria-valuenow={Math.round(currentMs / 1000)}
          onPointerDown={(e) => {
            scrubbingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrubPointer(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!scrubbingRef.current) return;
            scrubPointer(e.clientX);
          }}
          onPointerUp={(e) => {
            if (scrubbingRef.current) {
              scrubbingRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }
          }}
          onKeyDown={(e) => {
            const audio = audioRef.current;
            if (!audio) return;
            if (e.key === 'ArrowRight') {
              audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 2);
            } else if (e.key === 'ArrowLeft') {
              audio.currentTime = Math.max(0, audio.currentTime - 2);
            }
          }}
          className="flex h-7 touch-none cursor-pointer items-center gap-[3px] py-1"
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
                className={`w-[3px] flex-1 rounded-full transition-colors ${
                  isOwn
                    ? active
                      ? 'bg-white'
                      : 'bg-white/38'
                    : active
                      ? 'bg-[var(--musey-accent)]'
                      : 'bg-[var(--musey-text-muted)]/35'
                }`}
              />
            );
          })}
        </div>

        <div
          className={`flex items-center justify-between gap-2 font-mono text-[10px] ${
            isOwn ? 'text-white/85' : 'text-[var(--musey-text-muted)]'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <span>
              {playing || currentMs > 0
                ? formatDurationMs(currentMs)
                : formatDurationMs(totalDisplayMs)}
            </span>
            {!isOwn && !isListened ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tg-accent)]"
              />
            ) : null}
            <button
              type="button"
              onClick={handleCycleSpeed}
              aria-label={formatText(t.chat.playbackSpeedAria, {
                speed: String(speed),
              })}
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold transition-transform active:scale-95 ${
                isOwn
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)] hover:opacity-85'
              }`}
            >
              {speed}x
            </button>
          </div>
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

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { formatDurationMs } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface VideoNoteRecorderProps {
  locked: boolean;
  dragCancelRatio?: number;
  dragLockRatio?: number;
  autoSendRequested?: boolean;
  onRecorded: (file: File, durationMs: number) => void;
  onCancel: () => void;
}

const MAX_VIDEO_NOTE_MS = 60_000;
const CIRCLE_SIZE = 248;
const RING_RADIUS = 118;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function pickVideoNoteMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  const candidates = [
    { mime: 'video/webm;codecs=vp8,opus', clean: 'video/webm', ext: 'webm' },
    { mime: 'video/webm;codecs=vp9,opus', clean: 'video/webm', ext: 'webm' },
    { mime: 'video/webm', clean: 'video/webm', ext: 'webm' },
    { mime: 'video/mp4', clean: 'video/mp4', ext: 'mp4' },
  ];
  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mime)) {
      return { mimeType: item.clean, ext: item.ext };
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

export function VideoNoteRecorder({
  locked,
  dragCancelRatio = 0,
  dragLockRatio = 0,
  autoSendRequested = false,
  onRecorded,
  onCancel,
}: VideoNoteRecorderProps) {
  const { t } = useI18n();
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [paused, setPaused] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const activeMsRef = useRef<number>(0);
  const lastTickAtRef = useRef<number>(0);
  const pausedRef = useRef(false);
  const canceledRef = useRef(false);
  const onRecordedRef = useRef(onRecorded);
  const autoSentHandledRef = useRef(false);

  useEffect(() => {
    onRecordedRef.current = onRecorded;
  }, [onRecorded]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  const cleanupStreams = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (drawRafRef.current) {
      cancelAnimationFrame(drawRafRef.current);
      drawRafRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors during cleanup.
      }
    }
    recorderRef.current = null;
    rawStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    rawStreamRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      canceledRef.current = true;
      cleanupStreams();
    };
  }, [cleanupStreams]);

  useEffect(() => {
    let active = true;
    const initCapture = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        setErrorText(t.chat.cameraPermissionError);
        return;
      }

      try {
        const rawStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facingModeRef.current,
            width: { ideal: 480 },
            height: { ideal: 480 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        if (!active) {
          rawStream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        rawStreamRef.current = rawStream;

        const videoEl = liveVideoRef.current;
        if (videoEl) {
          videoEl.srcObject = rawStream;
          await videoEl.play().catch(() => {});
        }

        let recordStream: MediaStream = rawStream;
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 400;
        canvasRef.current = canvas;
        const ctx = canvas.getContext('2d');
        if (ctx && videoEl && typeof canvas.captureStream === 'function') {
          const drawLoop = () => {
            if (!rawStreamRef.current) return;
            const vw = videoEl.videoWidth || 400;
            const vh = videoEl.videoHeight || 400;
            const side = Math.min(vw, vh);
            const sx = (vw - side) / 2;
            const sy = (vh - side) / 2;
            ctx.save();
            if (facingModeRef.current === 'user') {
              ctx.translate(400, 0);
              ctx.scale(-1, 1);
            }
            ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, 400, 400);
            ctx.restore();
            drawRafRef.current = requestAnimationFrame(drawLoop);
          };
          drawRafRef.current = requestAnimationFrame(drawLoop);

          const canvasStream = canvas.captureStream(24);
          const audioTrack = rawStream.getAudioTracks()[0];
          if (audioTrack) {
            canvasStream.addTrack(audioTrack);
          }
          recordStream = canvasStream;
        }

        const { mimeType, ext } = pickVideoNoteMime();
        const recorder = new MediaRecorder(recordStream, {
          videoBitsPerSecond: 650_000,
          audioBitsPerSecond: 64_000,
        });
        recorderRef.current = recorder;
        chunksRef.current = [];
        canceledRef.current = false;
        pausedRef.current = false;
        activeMsRef.current = 0;
        lastTickAtRef.current = Date.now();

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const totalMs = Math.max(500, activeMsRef.current);
          const wasCanceled = canceledRef.current;
          const chunks = [...chunksRef.current];
          cleanupStreams();
          if (wasCanceled || chunks.length === 0) return;

          const blob = new Blob(chunks, { type: mimeType });
          if (blob.size <= 0) return;
          const file = new File([blob], `video-note-${Date.now()}.${ext}`, {
            type: mimeType,
          });
          onRecordedRef.current(file, totalMs);
        };

        recorder.start(200);
        timerRef.current = window.setInterval(() => {
          const now = Date.now();
          if (!pausedRef.current) {
            activeMsRef.current += now - lastTickAtRef.current;
            setDurationMs(activeMsRef.current);
            if (
              activeMsRef.current >= MAX_VIDEO_NOTE_MS &&
              recorder.state !== 'inactive'
            ) {
              canceledRef.current = false;
              recorder.stop();
            }
          }
          lastTickAtRef.current = now;
        }, 80);
      } catch {
        cleanupStreams();
        if (active) {
          setErrorText(t.chat.cameraPermissionError);
        }
      }
    };

    const startId = window.setTimeout(() => {
      void initCapture();
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(startId);
    };
  }, [cleanupStreams, t.chat.cameraPermissionError]);

  const finishAndSend = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      canceledRef.current = false;
      rec.stop();
    } else {
      onCancel();
    }
  }, [onCancel]);

  useEffect(() => {
    if (autoSendRequested && !autoSentHandledRef.current) {
      autoSentHandledRef.current = true;
      const timer = window.setTimeout(() => {
        finishAndSend();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [autoSendRequested, finishAndSend]);

  const handleSwitchCamera = async () => {
    const nextMode: 'user' | 'environment' =
      facingMode === 'user' ? 'environment' : 'user';
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: nextMode,
          width: { ideal: 480 },
          height: { ideal: 480 },
        },
      });
      const oldRaw = rawStreamRef.current;
      const oldVideoTracks = oldRaw?.getVideoTracks() ?? [];
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        nextStream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      if (oldRaw) {
        oldVideoTracks.forEach((tr) => {
          oldRaw.removeTrack(tr);
          tr.stop();
        });
        oldRaw.addTrack(newVideoTrack);
      }
      setFacingMode(nextMode);
      facingModeRef.current = nextMode;
      const videoEl = liveVideoRef.current;
      if (videoEl) {
        videoEl.srcObject = oldRaw ?? nextStream;
        await videoEl.play().catch(() => {});
      }
    } catch {
      // Keep active camera if device only exposes one lens.
    }
  };

  const handleTogglePause = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    if (rec.state === 'recording') {
      rec.pause();
      pausedRef.current = true;
      setPaused(true);
    } else if (rec.state === 'paused') {
      lastTickAtRef.current = Date.now();
      rec.resume();
      pausedRef.current = false;
      setPaused(false);
    }
  };

  const progress = Math.min(1, durationMs / MAX_VIDEO_NOTE_MS);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl select-none">
      {errorText ? (
        <div className="musey-spring-in flex w-full max-w-xs flex-col items-center gap-3 rounded-3xl border border-white/15 bg-[var(--musey-glass-strong)] p-6 text-center shadow-2xl">
          <AlertCircle className="h-10 w-10 text-[var(--musey-danger)]" />
          <p className="text-xs font-medium text-white">{errorText}</p>
          <button
            type="button"
            onClick={() => {
              canceledRef.current = true;
              cleanupStreams();
              onCancel();
            }}
            className="rounded-full bg-white/15 px-5 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            {t.common.close}
          </button>
        </div>
      ) : (
        <div className="musey-spring-in flex flex-col items-center">
          <div
            style={{
              width: CIRCLE_SIZE,
              height: CIRCLE_SIZE,
              transform: `scale(${1 - dragCancelRatio * 0.16})`,
            }}
            className="relative flex items-center justify-center transition-transform duration-75"
          >
            <svg
              width={CIRCLE_SIZE}
              height={CIRCLE_SIZE}
              viewBox={`0 0 ${CIRCLE_SIZE} ${CIRCLE_SIZE}`}
              className="pointer-events-none absolute inset-0 -rotate-90"
            >
              <circle
                cx={CIRCLE_SIZE / 2}
                cy={CIRCLE_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="5"
              />
              <circle
                cx={CIRCLE_SIZE / 2}
                cy={CIRCLE_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke={dragCancelRatio > 0.65 ? '#f43f5e' : 'var(--musey-accent)'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-75"
              />
            </svg>

            <div className="h-[224px] w-[224px] overflow-hidden rounded-full bg-black shadow-2xl ring-2 ring-white/20">
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full object-cover ${
                  facingMode === 'user' ? '-scale-x-100' : ''
                }`}
              />
            </div>

            <div className="absolute -bottom-3 flex items-center gap-2 rounded-full bg-black/75 px-3 py-1 text-xs font-mono font-semibold text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md">
              <span
                className={`h-2 w-2 rounded-full ${
                  paused ? 'bg-amber-400' : 'animate-pulse bg-rose-500'
                }`}
              />
              <span>{formatDurationMs(durationMs)} / 1:00</span>
            </div>
          </div>

          {!locked ? (
            <div className="mt-8 flex flex-col items-center gap-3">
              <div
                className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                  dragCancelRatio > 0.65
                    ? 'scale-105 bg-rose-500 text-white shadow-lg'
                    : 'bg-white/10 text-white/85 backdrop-blur-md'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.chat.slideLeftToCancel}</span>
              </div>
              <div
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-medium transition-all ${
                  dragLockRatio > 0.65
                    ? 'scale-105 bg-[var(--musey-accent)] text-white shadow-lg'
                    : 'bg-white/10 text-white/75 backdrop-blur-md'
                }`}
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>{t.chat.slideUpToLock}</span>
              </div>
            </div>
          ) : (
            <div className="mt-8 flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  canceledRef.current = true;
                  cleanupStreams();
                  onCancel();
                }}
                aria-label={t.chat.cancelRecording}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/40 backdrop-blur-md hover:bg-rose-500/40"
              >
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => void handleSwitchCamera()}
                aria-label={t.chat.switchCamera}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-white/25"
              >
                <RefreshCw className="h-5 w-5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleTogglePause}
                aria-label={paused ? t.chat.resumeRecording : t.chat.pauseRecording}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-white/25"
              >
                {paused ? (
                  <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                ) : (
                  <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={finishAndSend}
                aria-label={t.chat.sendMessage}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--musey-accent)] text-white shadow-xl hover:opacity-95"
              >
                <Send className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

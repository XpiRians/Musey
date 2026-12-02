'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  RefreshCw,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { formatDurationMs } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';

interface VideoNoteRecorderProps {
  onRecorded: (file: File, durationMs: number) => void;
  onCancel: () => void;
}

const MAX_VIDEO_NOTE_MS = 60_000;
const CIRCLE_SIZE = 224;
const RING_RADIUS = 106;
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
  onRecorded,
  onCancel,
}: VideoNoteRecorderProps) {
  const { t } = useI18n();
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<'recording' | 'preview' | 'error'>(
    'recording',
  );
  const [durationMs, setDurationMs] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [recordedFile, setRecordedFile] = useState<File | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const canceledRef = useRef(false);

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
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      canceledRef.current = true;
      cleanupStreams();
    };
  }, [cleanupStreams]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startCapture = useCallback(
    async (mode: 'user' | 'environment') => {
      cleanupStreams();
      setPhase('recording');
      setErrorText(null);
      setDurationMs(0);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        setPhase('error');
        setErrorText(t.chat.cameraPermissionError);
        return;
      }

      try {
        const rawStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: mode,
            width: { ideal: 480 },
            height: { ideal: 480 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        streamRef.current = rawStream;

        const videoEl = liveVideoRef.current;
        if (videoEl) {
          videoEl.srcObject = rawStream;
          await videoEl.play().catch(() => {});
        }

        // Crop 1:1 square via offscreen canvas when captureStream is supported for compact Supabase storage
        let recordStream: MediaStream = rawStream;
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 400;
        const ctx = canvas.getContext('2d');
        if (
          ctx &&
          videoEl &&
          typeof canvas.captureStream === 'function'
        ) {
          const drawLoop = () => {
            if (!streamRef.current) return;
            const vw = videoEl.videoWidth || 400;
            const vh = videoEl.videoHeight || 400;
            const side = Math.min(vw, vh);
            const sx = (vw - side) / 2;
            const sy = (vh - side) / 2;
            ctx.save();
            if (mode === 'user') {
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
        startedAtRef.current = Date.now();

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const totalMs = Math.max(500, Date.now() - startedAtRef.current);
          const wasCanceled = canceledRef.current;
          const chunks = [...chunksRef.current];
          cleanupStreams();
          if (wasCanceled || chunks.length === 0) return;

          const blob = new Blob(chunks, { type: mimeType });
          if (blob.size <= 0) return;
          const file = new File([blob], `video-note-${Date.now()}.${ext}`, {
            type: mimeType,
          });
          const nextPreview = URL.createObjectURL(file);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextPreview;
          });
          setRecordedFile(file);
          setDurationMs(totalMs);
          setPhase('preview');
        };

        recorder.start(250);
        timerRef.current = window.setInterval(() => {
          const elapsed = Date.now() - startedAtRef.current;
          setDurationMs(elapsed);
          if (elapsed >= MAX_VIDEO_NOTE_MS && recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 100);
      } catch {
        cleanupStreams();
        setPhase('error');
        setErrorText(t.chat.cameraPermissionError);
      }
    },
    [cleanupStreams, t.chat.cameraPermissionError],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      void startCapture(facingMode);
    }, 0);
    return () => window.clearTimeout(id);
  }, [facingMode, startCapture]);

  const progress = Math.min(1, durationMs / MAX_VIDEO_NOTE_MS);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl">
      <div className="flex w-full max-w-sm flex-col items-center rounded-[2rem] border border-white/20 bg-[var(--musey-glass-bg)] p-6 shadow-2xl ring-1 ring-white/15 backdrop-blur-2xl musey-spring-in">
        <div className="mb-4 flex w-full items-center justify-between">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--musey-text-primary)]">
            {phase === 'recording' ? (
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
            ) : null}
            {phase === 'preview'
              ? t.chat.videoNotePreviewTitle
              : t.chat.videoNoteRecordingTitle}
          </span>
          <button
            type="button"
            onClick={() => {
              canceledRef.current = true;
              cleanupStreams();
              onCancel();
            }}
            aria-label={t.common.cancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[var(--musey-text-secondary)] hover:bg-white/20 hover:text-[var(--musey-text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {phase === 'error' ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <AlertCircle className="h-10 w-10 text-[var(--musey-danger)]" />
            <p className="text-xs font-medium text-[var(--musey-danger)]">
              {errorText}
            </p>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-[var(--musey-border-strong)] px-4 py-2 text-xs font-semibold text-[var(--musey-text-primary)]"
            >
              {t.common.close}
            </button>
          </div>
        ) : (
          <>
            <div
              style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE }}
              className="relative flex items-center justify-center"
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
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="4"
                />
                <circle
                  cx={CIRCLE_SIZE / 2}
                  cy={CIRCLE_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--musey-accent)"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-[stroke-dashoffset] duration-100"
                />
              </svg>

              <div className="h-52 w-52 overflow-hidden rounded-full border-2 border-white/25 bg-black shadow-2xl">
                {phase === 'preview' && previewUrl ? (
                  <video
                    src={previewUrl}
                    autoPlay
                    loop
                    playsInline
                    controls={false}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <video
                    ref={liveVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`h-full w-full object-cover ${
                      facingMode === 'user' ? '-scale-x-100' : ''
                    }`}
                  />
                )}
              </div>
            </div>

            <p className="mt-4 font-mono text-sm font-semibold text-[var(--musey-text-primary)]">
              {formatDurationMs(durationMs)} / 1:00
            </p>

            <div className="mt-5 flex items-center gap-3">
              {phase === 'recording' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      canceledRef.current = true;
                      cleanupStreams();
                      onCancel();
                    }}
                    aria-label={t.chat.cancelRecording}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-danger)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((prev) =>
                        prev === 'user' ? 'environment' : 'user',
                      )
                    }
                    aria-label={t.chat.switchCamera}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        recorderRef.current &&
                        recorderRef.current.state !== 'inactive'
                      ) {
                        canceledRef.current = false;
                        recorderRef.current.stop();
                      }
                    }}
                    aria-label={t.chat.stopRecording}
                    className="inline-flex h-12 items-center gap-2 rounded-full bg-rose-500 px-5 text-xs font-semibold text-white shadow-lg hover:opacity-90"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{t.chat.stopRecording}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void startCapture(facingMode)}
                    className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-4 text-xs font-semibold text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.chat.retakeVideoNote}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (recordedFile) {
                        onRecorded(recordedFile, durationMs);
                      }
                    }}
                    className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[var(--musey-accent)] px-5 text-xs font-semibold text-white shadow-lg hover:bg-[var(--musey-accent-hover)]"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.chat.sendMessage}</span>
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

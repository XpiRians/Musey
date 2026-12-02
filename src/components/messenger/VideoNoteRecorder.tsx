'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { formatDurationMs } from '@/contracts';
import { useI18n } from '@/i18n/I18nProvider';
import { useToast } from '@/components/common/TgToast';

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

function pickVideoNoteMime(): {
  recorderMime: string | undefined;
  mimeType: string;
  ext: string;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { recorderMime: undefined, mimeType: 'video/webm', ext: 'webm' };
  }
  const candidates = [
    { mime: 'video/webm;codecs=vp8,opus', clean: 'video/webm', ext: 'webm' },
    { mime: 'video/webm;codecs=vp9,opus', clean: 'video/webm', ext: 'webm' },
    { mime: 'video/webm', clean: 'video/webm', ext: 'webm' },
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', clean: 'video/mp4', ext: 'mp4' },
    { mime: 'video/mp4', clean: 'video/mp4', ext: 'mp4' },
  ];
  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mime)) {
      return { recorderMime: item.mime, mimeType: item.clean, ext: item.ext };
    }
  }
  return { recorderMime: undefined, mimeType: 'video/webm', ext: 'webm' };
}

async function waitForVideoPlaying(videoEl: HTMLVideoElement): Promise<void> {
  if (videoEl.readyState >= 3 && !videoEl.paused) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      videoEl.removeEventListener('playing', done);
      window.clearTimeout(fallbackTimer);
      resolve();
    };
    const fallbackTimer = window.setTimeout(done, 800);
    videoEl.addEventListener('playing', done, { once: true });
    void videoEl.play().catch(done);
  });
}

function mapCameraError(
  err: unknown,
  fallbackText: string,
  locale: string,
): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return fallbackText;
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return locale === 'ru'
        ? 'Камера или микрофон не найдены на устройстве.'
        : 'Camera or microphone not found on this device.';
    }
    if (err.name === 'NotReadableError' || err.name === 'AbortError') {
      return locale === 'ru'
        ? 'Камера занята другим приложением. Закройте его и попробуйте снова.'
        : 'Camera is busy in another app. Close it and try again.';
    }
  }
  return fallbackText;
}

export function VideoNoteRecorder({
  locked,
  dragCancelRatio = 0,
  dragLockRatio = 0,
  autoSendRequested = false,
  onRecorded,
  onCancel,
}: VideoNoteRecorderProps) {
  const { locale, t } = useI18n();
  const { showToast } = useToast();
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(true);
  const [paused, setPaused] = useState(false);
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    file: File;
    url: string;
    durationMs: number;
  } | null>(null);
  const [captureEpoch, setCaptureEpoch] = useState(0);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  // Persistent output MediaStream keeps the audio track uninterrupted while swapping video tracks on camera flip
  const outputStreamRef = useRef<MediaStream | null>(null);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const activeMsRef = useRef<number>(0);
  const lastTickAtRef = useRef<number>(0);
  const pausedRef = useRef(false);
  const canceledRef = useRef(false);
  const stopActionRef = useRef<'send' | 'preview'>('preview');
  const onRecordedRef = useRef(onRecorded);
  const autoSentHandledRef = useRef(false);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    onRecordedRef.current = onRecorded;
  }, [onRecorded]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    previewUrlRef.current = previewData?.url ?? null;
  }, [previewData]);

  const cleanupStreams = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors during cleanup.
      }
    }
    recorderRef.current = null;
    outputStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    outputStreamRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      canceledRef.current = true;
      cleanupStreams();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, [cleanupStreams]);

  useEffect(() => {
    if (previewData) return;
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
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingModeRef.current },
            width: { ideal: 480 },
            height: { ideal: 480 },
            frameRate: { ideal: 30, max: 30 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        if (!active) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }

        // Enumerate devices only AFTER permission grant so mobile browsers expose real lens count
        if (navigator.mediaDevices.enumerateDevices) {
          void navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              if (!active) return;
              const videoInputs = devices.filter(
                (d) => d.kind === 'videoinput',
              );
              setHasMultipleCameras(videoInputs.length > 1);
            })
            .catch(() => {});
        }

        outputStreamRef.current = stream;

        const videoEl = liveVideoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await waitForVideoPlaying(videoEl);
        }
        if (!active) {
          stream.getTracks().forEach((tr) => tr.stop());
          outputStreamRef.current = null;
          return;
        }

        const { recorderMime, mimeType, ext } = pickVideoNoteMime();
        const recorderOptions: MediaRecorderOptions = {
          videoBitsPerSecond: 750_000,
          audioBitsPerSecond: 64_000,
          ...(recorderMime ? { mimeType: recorderMime } : {}),
        };
        const recorder = new MediaRecorder(stream, recorderOptions);
        recorderRef.current = recorder;
        chunksRef.current = [];
        canceledRef.current = false;
        pausedRef.current = false;
        activeMsRef.current = 0;
        lastTickAtRef.current = Date.now();
        stopActionRef.current = 'preview';

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const totalMs = Math.max(500, activeMsRef.current);
          const wasCanceled = canceledRef.current;
          const action = stopActionRef.current;
          const chunks = [...chunksRef.current];
          const actualMime = recorder.mimeType || mimeType;
          cleanupStreams();
          if (wasCanceled || chunks.length === 0) return;

          const blob = new Blob(chunks, { type: actualMime });
          if (blob.size <= 0) return;
          const file = new File([blob], `video-note-${Date.now()}.${ext}`, {
            type: actualMime,
          });
          if (action === 'send') {
            onRecordedRef.current(file, totalMs);
          } else {
            const url = URL.createObjectURL(blob);
            setPreviewData({ file, url, durationMs: totalMs });
          }
        };

        recorder.start(250);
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
              stopActionRef.current = 'preview';
              recorder.stop();
            }
          }
          lastTickAtRef.current = now;
        }, 80);
      } catch (err) {
        cleanupStreams();
        if (active) {
          setErrorText(
            mapCameraError(err, t.chat.cameraPermissionError, locale),
          );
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
  }, [cleanupStreams, captureEpoch, locale, previewData, t.chat.cameraPermissionError]);

  const finishRecording = useCallback(
    (action: 'send' | 'preview') => {
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        canceledRef.current = false;
        stopActionRef.current = action;
        try {
          rec.requestData?.();
        } catch {
          // Ignore browsers without requestData support.
        }
        rec.stop();
      } else if (!previewData) {
        onCancel();
      }
    },
    [onCancel, previewData],
  );

  useEffect(() => {
    if (autoSendRequested && !autoSentHandledRef.current) {
      autoSentHandledRef.current = true;
      const timer = window.setTimeout(() => {
        finishRecording('send');
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [autoSendRequested, finishRecording]);

  const handleSwitchCamera = async () => {
    if (switchingCamera || previewData) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    const prevMode = facingModeRef.current;
    const nextMode: 'user' | 'environment' =
      prevMode === 'user' ? 'environment' : 'user';
    const outStream = outputStreamRef.current;
    if (!outStream) return;

    setSwitchingCamera(true);
    // Stop old video tracks BEFORE opening the opposite lens so mobile ISP releases hardware cleanly
    for (const oldTrack of outStream.getVideoTracks()) {
      outStream.removeTrack(oldTrack);
      oldTrack.stop();
    }

    const requestVideoTrack = async (mode: 'user' | 'environment') =>
      navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 480 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      });

    try {
      const nextStream = await requestVideoTrack(nextMode);
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        nextStream.getTracks().forEach((tr) => tr.stop());
        throw new Error('No video track returned');
      }
      outStream.addTrack(newVideoTrack);
      facingModeRef.current = nextMode;
      setFacingMode(nextMode);
      const videoEl = liveVideoRef.current;
      if (videoEl) {
        videoEl.srcObject = outStream;
        await waitForVideoPlaying(videoEl);
      }
    } catch (err) {
      showToast(
        mapCameraError(err, t.chat.cameraPermissionError, locale),
        'error',
      );
      // Restore previous camera lens if switch failed
      try {
        const revertStream = await requestVideoTrack(prevMode);
        const revertTrack = revertStream.getVideoTracks()[0];
        if (revertTrack && outputStreamRef.current) {
          outputStreamRef.current.addTrack(revertTrack);
          facingModeRef.current = prevMode;
          setFacingMode(prevMode);
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = outputStreamRef.current;
            await waitForVideoPlaying(liveVideoRef.current);
          }
        }
      } catch {
        // Unable to re-acquire previous lens.
      }
    } finally {
      setSwitchingCamera(false);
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

  const handleRetake = () => {
    if (previewData?.url) {
      URL.revokeObjectURL(previewData.url);
    }
    setPreviewData(null);
    setDurationMs(0);
    setPaused(false);
    setCaptureEpoch((n) => n + 1);
  };

  const handleSendPreview = () => {
    if (!previewData) return;
    const { file, durationMs: dur, url } = previewData;
    URL.revokeObjectURL(url);
    setPreviewData(null);
    onRecordedRef.current(file, dur);
  };

  const progress = previewData
    ? 1
    : Math.min(1, durationMs / MAX_VIDEO_NOTE_MS);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl select-none">
      {errorText ? (
        <div className="musey-spring-in flex w-full max-w-xs flex-col items-center gap-3 rounded-3xl border border-white/15 bg-[var(--tg-bg-modal)] p-6 text-center shadow-2xl">
          <AlertCircle className="h-10 w-10 text-[var(--tg-danger)]" />
          <p className="text-xs font-medium text-[var(--tg-text-primary)]">{errorText}</p>
          <button
            type="button"
            onClick={() => {
              canceledRef.current = true;
              cleanupStreams();
              onCancel();
            }}
            className="rounded-full bg-[var(--tg-accent)] px-5 py-2 text-xs font-semibold text-white hover:opacity-90"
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
                stroke={dragCancelRatio > 0.65 ? '#f43f5e' : 'var(--tg-accent)'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-75"
              />
            </svg>

            <div className="h-[224px] w-[224px] overflow-hidden rounded-full bg-black shadow-2xl ring-2 ring-white/20">
              {previewData ? (
                <video
                  src={previewData.url}
                  autoPlay
                  loop
                  playsInline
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

            {!previewData && hasMultipleCameras ? (
              <button
                type="button"
                disabled={switchingCamera}
                onClick={() => void handleSwitchCamera()}
                aria-label={t.chat.switchCamera}
                title={t.chat.switchCamera}
                className="absolute top-2 right-2 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-1 ring-white/30 backdrop-blur-md transition-transform hover:scale-105 active:scale-90 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${switchingCamera ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            ) : null}

            <div className="absolute -bottom-3 flex items-center gap-2 rounded-full bg-black/75 px-3 py-1 font-mono text-xs font-semibold text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md">
              {previewData ? (
                <span>
                  {t.chat.videoNotePreviewTitle} ·{' '}
                  {formatDurationMs(previewData.durationMs)}
                </span>
              ) : (
                <>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      paused ? 'bg-amber-400' : 'animate-pulse bg-rose-500'
                    }`}
                  />
                  <span>{formatDurationMs(durationMs)} / 1:00</span>
                </>
              )}
            </div>
          </div>

          {previewData ? (
            <div className="mt-8 flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewData.url);
                  setPreviewData(null);
                  onCancel();
                }}
                aria-label={t.chat.cancelRecording}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/40 backdrop-blur-md hover:bg-rose-500/40"
              >
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleRetake}
                aria-label={t.chat.retakeVideoNote}
                title={t.chat.retakeVideoNote}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-white/25"
              >
                <RotateCcw className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleSendPreview}
                aria-label={t.chat.sendMessage}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white shadow-xl hover:opacity-95"
              >
                <Send className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          ) : !locked ? (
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
                    ? 'scale-105 bg-[var(--tg-accent)] text-white shadow-lg'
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

              {hasMultipleCameras ? (
                <button
                  type="button"
                  disabled={switchingCamera}
                  onClick={() => void handleSwitchCamera()}
                  aria-label={t.chat.switchCamera}
                  className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-white/25 disabled:opacity-50"
                >
                  <RefreshCw className="h-5 w-5" aria-hidden="true" />
                </button>
              ) : null}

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
                onClick={() => finishRecording('preview')}
                aria-label={t.chat.stopRecording}
                title={t.chat.stopRecording}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-white/25"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => finishRecording('send')}
                aria-label={t.chat.sendMessage}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white shadow-xl hover:opacity-95"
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

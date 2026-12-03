'use client';

import {
  buildAudioConstraints,
  getStoredAudioInputId,
} from './audio-devices';

let stashedCallStream: MediaStream | null = null;

export function stashCallMediaStream(stream: MediaStream | null) {
  if (stashedCallStream && stashedCallStream !== stream) {
    stashedCallStream.getTracks().forEach((tr) => tr.stop());
  }
  stashedCallStream = stream;
}

export function consumeStashedCallStream(): MediaStream | null {
  const s = stashedCallStream;
  stashedCallStream = null;
  return s;
}

export function clearStashedCallStream() {
  if (stashedCallStream) {
    stashedCallStream.getTracks().forEach((tr) => tr.stop());
    stashedCallStream = null;
  }
}

export function buildFallbackIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL?.trim();
  const turnUser = process.env.NEXT_PUBLIC_TURN_USERNAME?.trim();
  const turnCred = process.env.NEXT_PUBLIC_TURN_CREDENTIAL?.trim();
  if (turnUrl && turnUser && turnCred) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.unshift({
        urls: urls.length === 1 ? urls[0] : urls,
        username: turnUser,
        credential: turnCred,
      });
    }
  }
  return servers;
}

export function describeCallMediaError(
  err: unknown,
  callsStrings: {
    mediaUnavailableHttps: string;
    mediaDeviceBusy: string;
    micPermissionError: string;
  },
): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return callsStrings.mediaUnavailableHttps;
  }
  if (err instanceof DOMException) {
    if (err.name === 'NotReadableError' || err.name === 'AbortError') {
      return callsStrings.mediaDeviceBusy;
    }
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
      return callsStrings.micPermissionError;
    }
  }
  if (err instanceof Error && err.message === 'MEDIA_UNSUPPORTED') {
    return callsStrings.mediaUnavailableHttps;
  }
  return callsStrings.micPermissionError;
}

export interface SafeCallMediaResult {
  stream: MediaStream | null;
  audioGranted: boolean;
  videoGranted: boolean;
  error: unknown;
}

/**
 * Fault-tolerant getUserMedia wrapper for calls:
 * 1) Tries chosen microphone deviceId (+ video if requested).
 * 2) Retries without deviceId ({ audio: true }) if chosen device fails/disconnects.
 * 3) If video is denied, falls back to audio-only.
 * 4) If microphone is absent/busy/denied, returns { stream: null, audioGranted: false }
 *    so WebRTC can still proceed in recvonly mode and receive peer audio!
 */
export async function acquireCallMediaStreamSafe(
  withVideo: boolean,
  facingMode: 'user' | 'environment' = 'user',
): Promise<SafeCallMediaResult> {
  if (
    typeof window !== 'undefined' &&
    (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
  ) {
    return {
      stream: null,
      audioGranted: false,
      videoGranted: false,
      error: new Error('MEDIA_UNSUPPORTED'),
    };
  }

  const preferredMic = getStoredAudioInputId();
  const audioConstraint = buildAudioConstraints(preferredMic);
  const videoConstraint: MediaTrackConstraints | false = withVideo
    ? {
        facingMode: { ideal: facingMode },
        width: { ideal: 640 },
        height: { ideal: 480 },
      }
    : false;

  // Attempt 1: Preferred audio (+ video if needed)
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraint,
      video: videoConstraint,
    });
    return {
      stream,
      audioGranted: stream.getAudioTracks().length > 0,
      videoGranted: stream.getVideoTracks().length > 0,
      error: null,
    };
  } catch (firstErr) {
    console.warn('[call] getUserMedia attempt 1 failed:', firstErr);

    // Attempt 2: Drop custom deviceId and retry { audio: true } (+ video if needed)
    if (preferredMic) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: videoConstraint,
        });
        return {
          stream,
          audioGranted: stream.getAudioTracks().length > 0,
          videoGranted: stream.getVideoTracks().length > 0,
          error: null,
        };
      } catch (secondErr) {
        console.warn('[call] getUserMedia fallback without deviceId failed:', secondErr);
      }
    }

    // Attempt 3: If video call failed (camera missing/blocked), fall back to audio-only { audio: true }
    if (withVideo) {
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        return {
          stream: audioOnly,
          audioGranted: audioOnly.getAudioTracks().length > 0,
          videoGranted: false,
          error: firstErr,
        };
      } catch (audioErr) {
        console.warn('[call] audio-only getUserMedia failed:', audioErr);
        return {
          stream: null,
          audioGranted: false,
          videoGranted: false,
          error: audioErr,
        };
      }
    }

    return {
      stream: null,
      audioGranted: false,
      videoGranted: false,
      error: firstErr,
    };
  }
}

export async function acquireCallMediaStream(
  withVideo: boolean,
  facingMode: 'user' | 'environment' = 'user',
): Promise<{ stream: MediaStream; videoGranted: boolean }> {
  const res = await acquireCallMediaStreamSafe(withVideo, facingMode);
  if (!res.stream) {
    throw res.error ?? new Error('MEDIA_UNSUPPORTED');
  }
  return { stream: res.stream, videoGranted: res.videoGranted };
}

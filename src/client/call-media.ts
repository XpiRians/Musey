'use client';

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

export async function acquireCallMediaStream(
  withVideo: boolean,
  facingMode: 'user' | 'environment' = 'user',
): Promise<{ stream: MediaStream; videoGranted: boolean }> {
  if (
    typeof window !== 'undefined' &&
    !window.isSecureContext
  ) {
    throw new Error('MEDIA_UNSUPPORTED');
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('MEDIA_UNSUPPORTED');
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: withVideo
        ? {
            facingMode: { ideal: facingMode },
            width: { ideal: 640 },
            height: { ideal: 480 },
          }
        : false,
    });
    return { stream, videoGranted: withVideo };
  } catch (err) {
    if (withVideo) {
      const audioOnly = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      console.warn('[call] video track denied/unavailable, fallback to audio-only:', err);
      return { stream: audioOnly, videoGranted: false };
    }
    throw err;
  }
}

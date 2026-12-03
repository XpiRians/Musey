'use client';

export const AUDIO_INPUT_STORAGE_KEY = 'musey_audio_input_id';
export const AUDIO_OUTPUT_STORAGE_KEY = 'musey_audio_output_id';
export const AUDIO_DEVICES_CHANGED_EVENT = 'musey:audio-devices-changed';

export function getStoredAudioInputId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(AUDIO_INPUT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function getStoredAudioOutputId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(AUDIO_OUTPUT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAudioInputId(deviceId: string) {
  if (typeof window === 'undefined') return;
  try {
    if (deviceId) {
      window.localStorage.setItem(AUDIO_INPUT_STORAGE_KEY, deviceId);
    } else {
      window.localStorage.removeItem(AUDIO_INPUT_STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent(AUDIO_DEVICES_CHANGED_EVENT));
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

export function setStoredAudioOutputId(deviceId: string) {
  if (typeof window === 'undefined') return;
  try {
    if (deviceId) {
      window.localStorage.setItem(AUDIO_OUTPUT_STORAGE_KEY, deviceId);
    } else {
      window.localStorage.removeItem(AUDIO_OUTPUT_STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent(AUDIO_DEVICES_CHANGED_EVENT));
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

export function buildAudioConstraints(
  explicitDeviceId?: string | null,
): MediaTrackConstraints {
  const id = (explicitDeviceId ?? getStoredAudioInputId()).trim();
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(id ? { deviceId: { ideal: id } } : {}),
  };
}

export function isSetSinkIdSupported(): boolean {
  if (typeof window === 'undefined' || typeof HTMLMediaElement === 'undefined') {
    return false;
  }
  return 'setSinkId' in HTMLMediaElement.prototype;
}

export async function applyAudioOutputSink(
  mediaEl: HTMLMediaElement | null | undefined,
  explicitSinkId?: string | null,
): Promise<void> {
  if (!mediaEl || !isSetSinkIdSupported()) return;
  const sinkId = (explicitSinkId ?? getStoredAudioOutputId()).trim();
  const target = mediaEl as HTMLMediaElement & {
    setSinkId?: (id: string) => Promise<void>;
    sinkId?: string;
  };
  if (typeof target.setSinkId !== 'function') return;
  if ((target.sinkId ?? '') === sinkId) return;
  try {
    await target.setSinkId(sinkId);
  } catch (err) {
    console.warn('[audio] setSinkId failed:', err);
  }
}

export async function playTestToneToSink(
  explicitSinkId?: string | null,
): Promise<void> {
  if (typeof window === 'undefined') return;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return;

  const ctx = new Ctx();
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(659.25, now + 0.11); // E5
    osc.frequency.setValueAtTime(783.99, now + 0.22); // G5
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);

    const sinkId = (explicitSinkId ?? getStoredAudioOutputId()).trim();
    if (
      sinkId &&
      isSetSinkIdSupported() &&
      typeof ctx.createMediaStreamDestination === 'function'
    ) {
      const dest = ctx.createMediaStreamDestination();
      gain.connect(dest);
      const audioEl = new Audio();
      audioEl.srcObject = dest.stream;
      await applyAudioOutputSink(audioEl, sinkId);
      await audioEl.play().catch(() => {});
      osc.start(now);
      osc.stop(now + 0.44);
      window.setTimeout(() => {
        audioEl.pause();
        audioEl.srcObject = null;
        void ctx.close().catch(() => {});
      }, 520);
      return;
    }

    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 520);
  } catch (err) {
    void ctx.close().catch(() => {});
    console.warn('[audio] playTestToneToSink failed:', err);
  }
}

'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Mic, MicOff, RefreshCw, Volume2 } from 'lucide-react';
import {
  buildAudioConstraints,
  getStoredAudioInputId,
  getStoredAudioOutputId,
  isSetSinkIdSupported,
  playTestToneToSink,
  setStoredAudioInputId,
  setStoredAudioOutputId,
} from '@/client/audio-devices';
import { useI18n } from '@/i18n/I18nProvider';

export function AudioDevicesSettingsCard() {
  const { t } = useI18n();
  const micSelectId = useId();
  const speakerSelectId = useId();

  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState('');
  const [selectedOutputId, setSelectedOutputId] = useState('');
  const [sinkSupported, setSinkSupported] = useState(true);
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [testingSpeaker, setTestingSpeaker] = useState(false);

  const testStreamRef = useRef<MediaStream | null>(null);
  const testCtxRef = useRef<AudioContext | null>(null);
  const testRafRef = useRef<number | null>(null);

  const stopMicTest = useCallback(() => {
    if (testRafRef.current !== null) {
      window.cancelAnimationFrame(testRafRef.current);
      testRafRef.current = null;
    }
    if (testStreamRef.current) {
      testStreamRef.current.getTracks().forEach((tr) => tr.stop());
      testStreamRef.current = null;
    }
    if (testCtxRef.current && testCtxRef.current.state !== 'closed') {
      void testCtxRef.current.close().catch(() => {});
    }
    testCtxRef.current = null;
    setTestingMic(false);
    setMicLevel(0);
  }, []);

  useEffect(() => {
    let active = true;
    const syncDevices = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.enumerateDevices
      ) {
        return;
      }
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!active) return;
        const mics = devices.filter((d) => d.kind === 'audioinput');
        const speakers = devices.filter((d) => d.kind === 'audiooutput');
        setInputs(mics);
        setOutputs(speakers);
        setPermissionNeeded(
          mics.length > 0 && mics.every((d) => !d.label.trim()),
        );
        setSelectedInputId(getStoredAudioInputId());
        setSelectedOutputId(getStoredAudioOutputId());
        setSinkSupported(isSetSinkIdSupported());
      } catch {
        // Ignore enumerateDevices errors when mediaDevices is restricted.
      }
    };

    void syncDevices();
    const mediaDevices =
      typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    mediaDevices?.addEventListener?.('devicechange', syncDevices);
    return () => {
      active = false;
      mediaDevices?.removeEventListener?.('devicechange', syncDevices);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (testRafRef.current !== null) {
        window.cancelAnimationFrame(testRafRef.current);
      }
      testStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      if (testCtxRef.current && testCtxRef.current.state !== 'closed') {
        void testCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const handleRefreshDevices = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices ||
      refreshing
    ) {
      return;
    }
    setRefreshing(true);
    try {
      if (navigator.mediaDevices.getUserMedia) {
        try {
          const tempStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
          });
          tempStream.getTracks().forEach((tr) => tr.stop());
          setPermissionNeeded(false);
        } catch {
          setPermissionNeeded(true);
        }
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const speakers = devices.filter((d) => d.kind === 'audiooutput');
      setInputs(mics);
      setOutputs(speakers);
      setPermissionNeeded(
        mics.length > 0 && mics.every((d) => !d.label.trim()),
      );
      setSelectedInputId(getStoredAudioInputId());
      setSelectedOutputId(getStoredAudioOutputId());
      setSinkSupported(isSetSinkIdSupported());
    } finally {
      setRefreshing(false);
    }
  };

  const handleMicChange = (deviceId: string) => {
    setSelectedInputId(deviceId);
    setStoredAudioInputId(deviceId);
    if (testingMic) {
      stopMicTest();
    }
  };

  const handleSpeakerChange = (deviceId: string) => {
    setSelectedOutputId(deviceId);
    setStoredAudioOutputId(deviceId);
  };

  const handleToggleMicTest = async () => {
    if (testingMic) {
      stopMicTest();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) return;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(selectedInputId || null),
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(null),
        });
      }

      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }

      const ctx = new Ctx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      testStreamRef.current = stream;
      testCtxRef.current = ctx;
      setTestingMic(true);
      setPermissionNeeded(false);

      const data = new Uint8Array(analyser.fftSize);
      const sample = () => {
        if (!testStreamRef.current) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const norm = (data[i] - 128) / 128;
          sum += norm * norm;
        }
        const rms = Math.sqrt(sum / data.length);
        const pct = Math.min(100, Math.round(rms * 320));
        setMicLevel(pct);
        testRafRef.current = window.requestAnimationFrame(sample);
      };
      testRafRef.current = window.requestAnimationFrame(sample);
    } catch {
      setPermissionNeeded(true);
      stopMicTest();
    }
  };

  const handleTestSpeaker = async () => {
    if (testingSpeaker) return;
    setTestingSpeaker(true);
    try {
      await playTestToneToSink(selectedOutputId || null);
    } finally {
      window.setTimeout(() => setTestingSpeaker(false), 450);
    }
  };

  return (
    <fieldset className="musey-glass rounded-3xl border border-white/10 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <legend className="px-1 text-sm font-semibold text-[var(--musey-text-primary)]">
            {t.audioSettings.title}
          </legend>
          <p className="mt-1 text-xs text-[var(--musey-text-secondary)]">
            {t.audioSettings.subtitle}
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void handleRefreshDevices()}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-medium text-[var(--musey-text-primary)] transition-colors hover:border-[var(--musey-border-strong)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{t.audioSettings.refreshBtn}</span>
        </button>
      </div>

      {permissionNeeded ? (
        <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-[var(--musey-text-secondary)]">
          {t.audioSettings.micPermissionNeeded}
        </p>
      ) : null}

      <div className="mt-4 space-y-4">
        <div>
          <label
            htmlFor={micSelectId}
            className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--musey-text-secondary)]"
          >
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.audioSettings.micLabel}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              id={micSelectId}
              value={selectedInputId}
              onChange={(e) => handleMicChange(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-sm text-[var(--musey-text-primary)] outline-none focus:border-[var(--musey-accent)]"
            >
              <option value="">{t.audioSettings.systemDefault}</option>
              {inputs.map((device, index) => (
                <option key={device.deviceId || `in-${index}`} value={device.deviceId}>
                  {device.label || `${t.audioSettings.micLabel} #${index + 1}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleToggleMicTest()}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
                testingMic
                  ? 'border-[var(--musey-accent)] bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                  : 'border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] text-[var(--musey-text-primary)] hover:border-[var(--musey-border-strong)]'
              }`}
            >
              {testingMic ? (
                <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {testingMic
                  ? t.audioSettings.stopTestMicBtn
                  : t.audioSettings.testMicBtn}
              </span>
            </button>
          </div>
          {testingMic ? (
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--musey-bg-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--musey-accent)] transition-[width] duration-75"
                style={{ width: `${micLevel}%` }}
              />
            </div>
          ) : null}
        </div>

        <div>
          <label
            htmlFor={speakerSelectId}
            className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--musey-text-secondary)]"
          >
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.audioSettings.speakerLabel}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <select
              id={speakerSelectId}
              value={selectedOutputId}
              disabled={!sinkSupported}
              onChange={(e) => handleSpeakerChange(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 py-2 text-sm text-[var(--musey-text-primary)] outline-none focus:border-[var(--musey-accent)] disabled:opacity-60"
            >
              <option value="">{t.audioSettings.systemDefault}</option>
              {outputs.map((device, index) => (
                <option key={device.deviceId || `out-${index}`} value={device.deviceId}>
                  {device.label || `${t.audioSettings.speakerLabel} #${index + 1}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={testingSpeaker}
              onClick={() => void handleTestSpeaker()}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] px-3 text-xs font-medium text-[var(--musey-text-primary)] transition-colors hover:border-[var(--musey-border-strong)] disabled:opacity-50"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.audioSettings.testSpeakerBtn}</span>
            </button>
          </div>
          {!sinkSupported ? (
            <p className="mt-2 text-xs text-[var(--musey-text-muted)]">
              {t.audioSettings.sinkUnsupportedNote}
            </p>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}

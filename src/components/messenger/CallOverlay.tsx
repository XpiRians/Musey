'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { REALTIME_CHANNELS, type CallSessionDto } from '@/contracts';
import { updateCallActionApi } from '@/client/api-client';
import {
  getSupabaseBrowserClient,
  syncSupabaseRealtimeAuth,
} from '@/client/supabase';
import { useI18n } from '@/i18n/I18nProvider';
import { UserAvatar } from '@/components/common/UserAvatar';

interface CallOverlayProps {
  call: CallSessionDto;
  currentUserId: string;
  onCallUpdated: (call: CallSessionDto) => void;
  onClose: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function formatCallDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CallOverlay({
  call,
  currentUserId,
  onCallUpdated,
  onClose,
}: CallOverlayProps) {
  const { t } = useI18n();
  const isCaller = call.callerId === currentUserId;
  const peerProfile = isCaller ? call.calleeProfile : call.callerProfile;
  const peerName =
    peerProfile?.displayName ||
    (peerProfile?.username ? `@${peerProfile.username}` : 'MUSEY');

  const [micMuted, setMicMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(Boolean(call.hasVideo));
  const [callFacingMode, setCallFacingMode] = useState<'user' | 'environment'>('user');
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [peerVideoEnabled, setPeerVideoEnabled] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [connectionText, setConnectionText] = useState<string>('');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const prewarmedStreamRef = useRef<MediaStream | null>(null);
  const callFacingModeRef = useRef<'user' | 'environment'>('user');
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<ReturnType<
    ReturnType<typeof getSupabaseBrowserClient>['channel']
  > | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callRef = useRef(call);
  const endedBySelfRef = useRef(false);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  const cleanupMediaAndRtc = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (prewarmedStreamRef.current) {
      prewarmedStreamRef.current.getTracks().forEach((track) => track.stop());
      prewarmedStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, []);

  const endCallOnServer = useCallback(
    async (action: 'decline' | 'end' | 'missed' | 'busy', reason?: string) => {
      if (endedBySelfRef.current) return;
      endedBySelfRef.current = true;
      setBusyAction(true);
      try {
        await channelRef.current?.send({
          type: 'broadcast',
          event: 'hangup',
          payload: { by: currentUserId, reason: action },
        });
      } catch {
        // Ignore broadcast errors during teardown.
      }
      try {
        const res = await updateCallActionApi(callRef.current.id, action, reason);
        if (res.ok) {
          onCallUpdated(res.data);
        }
      } finally {
        cleanupMediaAndRtc();
        setBusyAction(false);
        onClose();
      }
    },
    [cleanupMediaAndRtc, currentUserId, onCallUpdated, onClose],
  );

  // Active call duration timer
  useEffect(() => {
    if (call.status !== 'active') return;
    const baseMs = call.answeredAt ? Date.parse(call.answeredAt) : Date.now();
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [call.answeredAt, call.status]);

  // Auto-timeout ringing after 45s on caller side
  useEffect(() => {
    if (call.status !== 'ringing' || !isCaller) return;
    const timer = window.setTimeout(() => {
      void endCallOnServer('missed', 'timeout');
    }, 45_000);
    return () => window.clearTimeout(timer);
  }, [call.status, endCallOnServer, isCaller]);

  // Terminate active/ringing call cleanly when closing browser tab
  useEffect(() => {
    const handleUnload = () => {
      const current = callRef.current;
      if (
        !endedBySelfRef.current &&
        (current.status === 'ringing' || current.status === 'active')
      ) {
        try {
          void fetch(`/api/v1/calls/${current.id}`, {
            method: 'PATCH',
            keepalive: true,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: current.status === 'ringing' && !isCaller ? 'decline' : 'end',
              endReason: 'tab_closed',
            }),
          });
        } catch {
          // Ignore unload fetch failure.
        }
      }
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [isCaller]);

  // Sync speaker mute/volume to remote audio/video elements
  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = !speakerEnabled;
      remoteAudioRef.current.volume = speakerEnabled ? 1 : 0;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = !speakerEnabled;
    }
  }, [speakerEnabled]);

  const attachLocalTracks = useCallback(async (withVideo: boolean) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('MEDIA_UNSUPPORTED');
    }
    let stream: MediaStream | null = prewarmedStreamRef.current;
    prewarmedStreamRef.current = null;

    if (!stream || !stream.getTracks().some((tItem) => tItem.readyState === 'live')) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: withVideo
            ? {
                facingMode: { ideal: callFacingModeRef.current },
                width: { ideal: 640 },
                height: { ideal: 480 },
              }
            : false,
        });
      } catch (err) {
        if (withVideo) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          setVideoEnabled(false);
          setMediaError(t.calls.cameraFallbackNotice);
        } else {
          throw err;
        }
      }
    }

    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = pcRef.current;
    if (pc) {
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
    }
    return stream;
  }, [t.calls.cameraFallbackNotice]);

  // WebRTC + Realtime Broadcast signaling once call is active (or caller prepares while ringing)
  useEffect(() => {
    if (call.status !== 'active' && !(call.status === 'ringing' && isCaller)) {
      return;
    }

    let cancelled = false;
    const supabase = getSupabaseBrowserClient();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    const remoteStream = new MediaStream();
    remoteStreamRef.current = remoteStream;

    pc.ontrack = (event) => {
      const streams = event.streams;
      if (streams && streams[0]) {
        for (const track of streams[0].getTracks()) {
          if (!remoteStream.getTracks().some((tItem) => tItem.id === track.id)) {
            remoteStream.addTrack(track);
          }
        }
      } else {
        remoteStream.addTrack(event.track);
      }

      if (event.track.kind === 'video') {
        setPeerVideoEnabled(true);
        event.track.onended = () => setPeerVideoEnabled(false);
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        void remoteAudioRef.current.play().catch(() => {});
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'ice-candidate',
          payload: {
            from: currentUserId,
            candidate: event.candidate.toJSON(),
          },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (cancelled) return;
      const state = pc.connectionState;
      if (state === 'connected') {
        setConnectionText(t.calls.connected);
      } else if (state === 'connecting') {
        setConnectionText(t.calls.connecting);
      } else if (state === 'failed' || state === 'disconnected') {
        setConnectionText(t.calls.reconnecting);
      }
    };

    const flushCandidates = async () => {
      const queued = [...pendingCandidatesRef.current];
      pendingCandidatesRef.current = [];
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale ICE candidate.
        }
      }
    };

    const sendOffer = async () => {
      if (cancelled || !channelRef.current) return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await channelRef.current.send({
          type: 'broadcast',
          event: 'offer',
          payload: {
            from: currentUserId,
            sdp: offer,
            hasVideo: Boolean(localStreamRef.current?.getVideoTracks().length),
          },
        });
      } catch {
        setMediaError(t.calls.connectionFailed);
      }
    };

    const channel = supabase.channel(REALTIME_CHANNELS.call(call.id), {
      config: { broadcast: { self: false } },
    });
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'ready' }, () => {
        if (isCaller && pc.signalingState === 'stable') {
          void sendOffer();
        }
      })
      .on('broadcast', { event: 'offer' }, async ({ payload }) => {
        const data = payload as {
          from?: string;
          sdp?: RTCSessionDescriptionInit;
          hasVideo?: boolean;
        };
        if (!data?.sdp || data.from === currentUserId) return;
        try {
          if (data.hasVideo !== undefined) {
            setPeerVideoEnabled(Boolean(data.hasVideo));
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushCandidates();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await channel.send({
            type: 'broadcast',
            event: 'answer',
            payload: {
              from: currentUserId,
              sdp: answer,
              hasVideo: Boolean(localStreamRef.current?.getVideoTracks().length),
            },
          });
        } catch {
          setMediaError(t.calls.connectionFailed);
        }
      })
      .on('broadcast', { event: 'answer' }, async ({ payload }) => {
        const data = payload as {
          from?: string;
          sdp?: RTCSessionDescriptionInit;
          hasVideo?: boolean;
        };
        if (!data?.sdp || data.from === currentUserId) return;
        try {
          if (data.hasVideo !== undefined) {
            setPeerVideoEnabled(Boolean(data.hasVideo));
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushCandidates();
        } catch {
          setMediaError(t.calls.connectionFailed);
        }
      })
      .on('broadcast', { event: 'ice-candidate' }, async ({ payload }) => {
        const data = payload as {
          from?: string;
          candidate?: RTCIceCandidateInit;
        };
        if (!data?.candidate || data.from === currentUserId) return;
        if (!pc.remoteDescription) {
          pendingCandidatesRef.current.push(data.candidate);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch {
          // Ignore malformed candidate.
        }
      })
      .on('broadcast', { event: 'media-state' }, ({ payload }) => {
        const data = payload as { from?: string; videoEnabled?: boolean };
        if (data.from === currentUserId) return;
        if (typeof data.videoEnabled === 'boolean') {
          setPeerVideoEnabled(data.videoEnabled);
        }
      })
      .on('broadcast', { event: 'hangup' }, () => {
        if (!cancelled) {
          cleanupMediaAndRtc();
          onClose();
        }
      });

    void (async () => {
      try {
        await attachLocalTracks(Boolean(call.hasVideo));
      } catch {
        if (!cancelled) {
          setMediaError(t.calls.micPermissionError);
          if (call.status === 'active') {
            void endCallOnServer('end', 'media_denied');
          }
        }
        return;
      }

      if (cancelled) return;
      await syncSupabaseRealtimeAuth(supabase);
      if (cancelled) return;

      channel.subscribe((status) => {
        if (cancelled) return;
        if (status === 'SUBSCRIBED') {
          if (!isCaller && call.status === 'active') {
            void channel.send({
              type: 'broadcast',
              event: 'ready',
              payload: { from: currentUserId },
            });
          } else if (isCaller && call.status === 'active') {
            void sendOffer();
          }
        }
      });
    })();

    return () => {
      cancelled = true;
      channelRef.current = null;
      void supabase.removeChannel(channel);
      cleanupMediaAndRtc();
    };
  }, [
    attachLocalTracks,
    call.hasVideo,
    call.id,
    call.status,
    cleanupMediaAndRtc,
    currentUserId,
    endCallOnServer,
    isCaller,
    onClose,
    t.calls.connected,
    t.calls.connecting,
    t.calls.connectionFailed,
    t.calls.micPermissionError,
    t.calls.reconnecting,
  ]);

  const handleAccept = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setMediaError(null);
    // Unlock audio element & request user media directly within mobile touch gesture
    if (remoteAudioRef.current) {
      try {
        await remoteAudioRef.current.play().catch(() => {});
      } catch {
        // Ignore silent autoplay unlock attempt.
      }
    }
    if (navigator.mediaDevices?.getUserMedia && !prewarmedStreamRef.current) {
      try {
        prewarmedStreamRef.current = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: call.hasVideo
            ? {
                facingMode: { ideal: callFacingModeRef.current },
                width: { ideal: 640 },
                height: { ideal: 480 },
              }
            : false,
        });
      } catch {
        if (call.hasVideo) {
          try {
            prewarmedStreamRef.current = await navigator.mediaDevices.getUserMedia({
              audio: true,
            });
            setVideoEnabled(false);
            setMediaError(t.calls.cameraFallbackNotice);
          } catch {
            // attachLocalTracks handles permission fallback if needed.
          }
        }
      }
    }
    try {
      const res = await updateCallActionApi(call.id, 'accept');
      if (res.ok) {
        onCallUpdated(res.data);
      } else {
        prewarmedStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        prewarmedStreamRef.current = null;
        setMediaError(res.error.message);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSwitchCallCamera = async () => {
    if (switchingCamera || !videoEnabled) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    const prevMode = callFacingModeRef.current;
    const nextMode: 'user' | 'environment' =
      prevMode === 'user' ? 'environment' : 'user';
    const localStream = localStreamRef.current;
    if (!localStream) return;

    setSwitchingCamera(true);
    for (const oldTrack of localStream.getVideoTracks()) {
      localStream.removeTrack(oldTrack);
      oldTrack.stop();
    }
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextMode },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) {
        camStream.getTracks().forEach((tr) => tr.stop());
        throw new Error('NO_CAMERA_TRACK');
      }
      localStream.addTrack(newTrack);
      callFacingModeRef.current = nextMode;
      setCallFacingMode(nextMode);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStream;
      }
      const pc = pcRef.current;
      if (pc) {
        const videoSender = pc
          .getSenders()
          .find((s) => s.track?.kind === 'video' || !s.track);
        if (videoSender) {
          await videoSender.replaceTrack(newTrack);
        } else {
          pc.addTrack(newTrack, localStream);
        }
      }
    } catch {
      setMediaError(t.calls.cameraFallbackNotice);
    } finally {
      setSwitchingCamera(false);
    }
  };

  const handleToggleMic = () => {
    const nextMuted = !micMuted;
    setMicMuted(nextMuted);
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
  };

  const handleToggleVideo = async () => {
    const nextVideo = !videoEnabled;
    if (!nextVideo) {
      localStreamRef.current?.getVideoTracks().forEach((track) => {
        track.enabled = false;
      });
      setVideoEnabled(false);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'media-state',
        payload: { from: currentUserId, videoEnabled: false },
      });
      return;
    }

    const existingVideo = localStreamRef.current?.getVideoTracks()[0];
    if (existingVideo) {
      existingVideo.enabled = true;
      setVideoEnabled(true);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'media-state',
        payload: { from: currentUserId, videoEnabled: true },
      });
      return;
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      const camTrack = camStream.getVideoTracks()[0];
      if (!camTrack) return;

      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream();
      }
      localStreamRef.current.addTrack(camTrack);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }

      const pc = pcRef.current;
      if (pc) {
        pc.addTrack(camTrack, localStreamRef.current);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await channelRef.current?.send({
          type: 'broadcast',
          event: 'offer',
          payload: {
            from: currentUserId,
            sdp: offer,
            hasVideo: true,
          },
        });
      }

      setVideoEnabled(true);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'media-state',
        payload: { from: currentUserId, videoEnabled: true },
      });
    } catch {
      setMediaError(t.calls.cameraFallbackNotice);
    }
  };

  const statusLabel =
    call.status === 'ringing'
      ? isCaller
        ? t.calls.callingStatus
        : t.calls.incomingStatus
      : call.status === 'active'
        ? connectionText || formatCallDuration(elapsedSec)
        : t.calls.endedStatus;

  if (minimized) {
    return (
      <div className="fixed top-4 right-4 z-50 flex items-center gap-3 rounded-full border border-white/20 bg-[var(--musey-glass-bg)] px-3.5 py-2 shadow-2xl backdrop-blur-xl ring-1 ring-white/15 musey-spring-in">
        <audio ref={remoteAudioRef} autoPlay playsInline />
        <UserAvatar
          name={peerName}
          avatarUrl={peerProfile?.avatarUrl}
          size="sm"
          isOnline
        />
        <div className="min-w-0">
          <p className="max-w-[120px] truncate text-xs font-semibold text-[var(--musey-text-primary)]">
            {peerName}
          </p>
          <p className="font-mono text-[11px] text-[var(--musey-teal)]">
            {call.status === 'active'
              ? formatCallDuration(elapsedSec)
              : statusLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          aria-label={t.calls.expandCall}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[var(--musey-text-primary)] hover:bg-white/20"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() =>
            void endCallOnServer(
              call.status === 'ringing' && !isCaller ? 'decline' : 'end',
            )
          }
          aria-label={t.calls.endCall}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--musey-danger)] text-white hover:opacity-90"
        >
          <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.calls.callTitle}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-2xl sm:p-4"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <div className="relative flex h-[100dvh] w-full flex-col items-center justify-between overflow-hidden bg-gradient-to-b from-slate-900/95 via-slate-900/90 to-indigo-950/95 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-white shadow-[0_32px_96px_-20px_rgba(0,0,0,0.75)] ring-1 ring-white/15 backdrop-blur-2xl sm:h-auto sm:max-w-md sm:rounded-[2rem] sm:border sm:border-white/20 sm:p-6 musey-spring-in">
        {peerProfile?.avatarUrl ? (
          <div
            aria-hidden="true"
            style={{ backgroundImage: `url(${peerProfile.avatarUrl})` }}
            className="pointer-events-none absolute inset-0 scale-125 bg-cover bg-center opacity-20 blur-3xl"
          />
        ) : null}

        <div className="relative z-10 flex w-full items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-white/90">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            {call.hasVideo || videoEnabled || peerVideoEnabled
              ? t.calls.videoCallBadge
              : t.calls.voiceCallBadge}
          </span>
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label={t.calls.minimizeCall}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 hover:bg-white/20"
          >
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="relative z-10 mt-6 flex w-full flex-col items-center">
          {peerVideoEnabled ? (
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl border border-white/20 bg-black shadow-xl">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="h-full w-full object-cover"
              />
              {videoEnabled ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`absolute right-3 bottom-3 h-24 w-20 rounded-2xl border border-white/30 bg-black object-cover shadow-lg ${
                    callFacingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              ) : null}
            </div>
          ) : (
            <div className="relative flex flex-col items-center py-4">
              <div className="relative">
                {call.status === 'ringing' ? (
                  <span
                    aria-hidden="true"
                    className="absolute -inset-3 animate-ping rounded-full bg-indigo-400/25"
                  />
                ) : null}
                <div className="rounded-full ring-4 ring-white/15">
                  <UserAvatar
                    name={peerName}
                    avatarUrl={peerProfile?.avatarUrl}
                    size="lg"
                  />
                </div>
              </div>
              {videoEnabled ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`mt-4 h-28 w-28 rounded-full border-2 border-white/30 bg-black object-cover shadow-lg ${
                    callFacingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              ) : null}
            </div>
          )}

          <h2 className="mt-4 text-xl font-bold tracking-tight text-white">
            {peerName}
          </h2>
          {peerProfile?.username ? (
            <p className="font-mono text-xs text-white/65">
              @{peerProfile.username}
            </p>
          ) : null}
          <p className="mt-2 font-mono text-sm font-medium text-emerald-300">
            {call.status === 'active'
              ? `${formatCallDuration(elapsedSec)}${connectionText ? ` · ${connectionText}` : ''}`
              : statusLabel}
          </p>

          {mediaError ? (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3 py-2 text-center text-xs text-rose-100"
            >
              {mediaError}
            </p>
          ) : null}
        </div>

        <div className="relative z-10 mt-8 flex w-full items-center justify-center gap-4">
          {call.status === 'ringing' && !isCaller ? (
            <>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void endCallOnServer('decline')}
                aria-label={t.calls.declineCall}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:opacity-60"
              >
                <PhoneOff className="h-6 w-6" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleAccept()}
                aria-label={t.calls.acceptCall}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:opacity-60"
              >
                <Phone className="h-6 w-6" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleToggleMic}
                aria-label={micMuted ? t.calls.unmuteMic : t.calls.muteMic}
                className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                  micMuted
                    ? 'border-white bg-white text-slate-950'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {micMuted ? (
                  <MicOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Mic className="h-5 w-5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSpeakerEnabled((prev) => !prev)}
                aria-label={
                  speakerEnabled ? t.calls.speakerOff : t.calls.speakerOn
                }
                className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                  speakerEnabled
                    ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                    : 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                }`}
              >
                {speakerEnabled ? (
                  <Volume2 className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-5 w-5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleVideo()}
                aria-label={
                  videoEnabled ? t.calls.disableVideo : t.calls.enableVideo
                }
                className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all ${
                  videoEnabled
                    ? 'border-white bg-white text-slate-950'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {videoEnabled ? (
                  <Video className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <VideoOff className="h-5 w-5" aria-hidden="true" />
                )}
              </button>

              {videoEnabled ? (
                <button
                  type="button"
                  disabled={switchingCamera}
                  onClick={() => void handleSwitchCallCamera()}
                  aria-label={t.calls.switchCamera}
                  title={t.calls.switchCamera}
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-5 w-5 ${switchingCamera ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              ) : null}

              <button
                type="button"
                disabled={busyAction}
                onClick={() => void endCallOnServer('end')}
                aria-label={t.calls.endCall}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:opacity-60"
              >
                <PhoneOff className="h-6 w-6" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

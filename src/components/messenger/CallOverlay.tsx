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
import {
  fetchCallIceServersApi,
  listCallsApi,
  updateCallActionApi,
} from '@/client/api-client';
import {
  AUDIO_DEVICES_CHANGED_EVENT,
  applyAudioOutputSink,
} from '@/client/audio-devices';
import {
  acquireCallMediaStreamSafe,
  buildFallbackIceServers,
  clearStashedCallStream,
  consumeStashedCallStream,
  timedGetUserMedia,
} from '@/client/call-media';
import {
  getSupabaseBrowserClient,
  syncSupabaseRealtimeAuth,
} from '@/client/supabase';
import { useI18n } from '@/i18n/I18nProvider';
import { useToast } from '@/components/common/TgToast';
import { UserAvatar } from '@/components/common/UserAvatar';

interface CallOverlayProps {
  call: CallSessionDto;
  currentUserId: string;
  onCallUpdated: (call: CallSessionDto) => void;
  onClose: () => void;
}

type CallUiPhase = 'calling' | 'connecting' | 'connected' | 'failed';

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
  const { showToast } = useToast();
  const isCaller = call.callerId === currentUserId;
  const peerProfile = isCaller ? call.calleeProfile : call.callerProfile;
  const peerName =
    peerProfile?.displayName ||
    (peerProfile?.username ? `@${peerProfile.username}` : 'MUSEY');

  const [micMuted, setMicMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(Boolean(call.hasVideo));
  const [callFacingMode, setCallFacingMode] = useState<'user' | 'environment'>(
    'user',
  );
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [peerVideoEnabled, setPeerVideoEnabled] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uiPhase, setUiPhase] = useState<CallUiPhase>(
    call.status === 'active' ? 'connecting' : 'calling',
  );
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const prewarmedStreamRef = useRef<MediaStream | null>(null);
  const callFacingModeRef = useRef<'user' | 'environment'>('user');
  const remoteVideoStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioStreamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<ReturnType<
    ReturnType<typeof getSupabaseBrowserClient>['channel']
  > | null>(null);
  const channelSubscribedRef = useRef(false);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const earlyOfferRef = useRef<{
    from?: string;
    sdp: RTCSessionDescriptionInit;
    hasVideo?: boolean;
  } | null>(null);
  const applyOfferRef = useRef<
    ((data: {
      from?: string;
      sdp: RTCSessionDescriptionInit;
      hasVideo?: boolean;
    }) => Promise<void>) | null
  >(null);
  const peerReadyRef = useRef(false);
  const offerInFlightRef = useRef(false);
  const readyBeaconTimerRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callRef = useRef(call);
  const endedBySelfRef = useRef(false);
  const speakerEnabledRef = useRef(speakerEnabled);
  const tCallsRef = useRef(t.calls);
  const showToastRef = useRef(showToast);
  const onCallUpdatedRef = useRef(onCallUpdated);
  const onCloseRef = useRef(onClose);
  const attachInFlightRef = useRef<Promise<MediaStream | null> | null>(null);

  useEffect(() => {
    speakerEnabledRef.current = speakerEnabled;
  }, [speakerEnabled]);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  useEffect(() => {
    tCallsRef.current = t.calls;
    showToastRef.current = showToast;
    onCallUpdatedRef.current = onCallUpdated;
    onCloseRef.current = onClose;
  }, [onCallUpdated, onClose, showToast, t.calls]);

  const stopReadyBeacon = useCallback(() => {
    if (readyBeaconTimerRef.current !== null) {
      window.clearInterval(readyBeaconTimerRef.current);
      readyBeaconTimerRef.current = null;
    }
  }, []);

  const stopConnectTimeout = useCallback(() => {
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
  }, []);

  const cleanupMediaAndRtc = useCallback(() => {
    stopReadyBeacon();
    stopConnectTimeout();
    clearStashedCallStream();
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onsignalingstatechange = null;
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
    remoteVideoStreamRef.current = null;
    remoteAudioStreamRef.current = null;
    pendingCandidatesRef.current = [];
    peerReadyRef.current = false;
    offerInFlightRef.current = false;
    channelSubscribedRef.current = false;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, [stopConnectTimeout, stopReadyBeacon]);

  const endCallOnServer = useCallback(
    async (action: 'decline' | 'end' | 'missed' | 'busy', reason?: string) => {
      if (endedBySelfRef.current) return;
      endedBySelfRef.current = true;
      setBusyAction(true);
      console.info(
        `[call] ending session callId=${callRef.current.id} action=${action} reason=${reason ?? 'user'}`,
      );
      try {
        await channelRef.current?.send({
          type: 'broadcast',
          event: 'hangup',
          payload: { by: currentUserId, reason: action },
        });
      } catch {
        // Ignore broadcast errors during teardown.
      }
      const controller = new AbortController();
      const abortTimer = window.setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await updateCallActionApi(
          callRef.current.id,
          action,
          reason,
          controller.signal,
        );
        if (res.ok) {
          onCallUpdatedRef.current(res.data);
        } else {
          console.error('[call] updateCallActionApi failed:', res.error);
        }
      } finally {
        window.clearTimeout(abortTimer);
        cleanupMediaAndRtc();
        setBusyAction(false);
        onCloseRef.current();
      }
    },
    [cleanupMediaAndRtc, currentUserId],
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

  // Auto-timeout ringing after 45s (caller marks missed; callee closes unanswered overlay)
  useEffect(() => {
    if (call.status !== 'ringing') return;
    const startedMs = Date.parse(call.startedAt);
    const remainingMs = Number.isFinite(startedMs)
      ? Math.max(1000, 45_000 - (Date.now() - startedMs))
      : 45_000;
    const timer = window.setTimeout(() => {
      console.warn(`[call] ringing timeout reached (45s) callId=${call.id}`);
      if (isCaller) {
        void endCallOnServer('missed', 'timeout');
      } else {
        cleanupMediaAndRtc();
        onCloseRef.current();
      }
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [call.id, call.startedAt, call.status, cleanupMediaAndRtc, endCallOnServer, isCaller]);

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

  // Sync speaker mute/volume & output device to remote audio element
  useEffect(() => {
    const el = remoteAudioRef.current;
    if (!el) return;
    el.muted = !speakerEnabled;
    el.volume = speakerEnabled ? 1 : 0;
  }, [speakerEnabled, minimized]);

  useEffect(() => {
    const syncSink = () => {
      if (remoteAudioRef.current) {
        void applyAudioOutputSink(remoteAudioRef.current);
      }
    };
    syncSink();
    window.addEventListener(AUDIO_DEVICES_CHANGED_EVENT, syncSink);
    return () => {
      window.removeEventListener(AUDIO_DEVICES_CHANGED_EVENT, syncSink);
    };
  }, [minimized]);

  const ensureRecvOnlyTransceivers = useCallback(
    (pc: RTCPeerConnection, withVideo: boolean) => {
      const transceivers = pc.getTransceivers();
      const hasAudioTransceiver = transceivers.some(
        (tr) =>
          tr.sender.track?.kind === 'audio' || tr.receiver.track?.kind === 'audio',
      );
      if (!hasAudioTransceiver) {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch (err) {
          console.warn('[call] addTransceiver(audio, recvonly) failed:', err);
        }
      }
      if (withVideo) {
        const hasVideoTransceiver = transceivers.some(
          (tr) =>
            tr.sender.track?.kind === 'video' || tr.receiver.track?.kind === 'video',
        );
        if (!hasVideoTransceiver) {
          try {
            pc.addTransceiver('video', { direction: 'recvonly' });
          } catch (err) {
            console.warn('[call] addTransceiver(video, recvonly) failed:', err);
          }
        }
      }
    },
    [],
  );

  const attachLocalTracksToPc = useCallback(
    async (withVideo: boolean): Promise<MediaStream | null> => {
      if (attachInFlightRef.current) {
        return attachInFlightRef.current;
      }

      const runAttach = async (): Promise<MediaStream | null> => {
        let stream =
          localStreamRef.current ??
          prewarmedStreamRef.current ??
          consumeStashedCallStream();
        prewarmedStreamRef.current = null;

        if (
          !stream ||
          !stream.getTracks().some((tItem) => tItem.readyState === 'live')
        ) {
          console.info(`[call] before-getUserMedia withVideo=${withVideo}`);
          const acquired = await acquireCallMediaStreamSafe(
            withVideo,
            callFacingModeRef.current,
          );
          if (acquired.timedOut) {
            console.warn('[call] timeout getUserMedia (8s) -> recvonly');
          } else {
            console.info(
              `[call] getUserMedia-result audio=${acquired.audioGranted} video=${acquired.videoGranted}`,
            );
          }
          stream = acquired.stream;
          if (!acquired.audioGranted) {
            setMicMuted(true);
            setMediaError(tCallsRef.current.recvOnlyNotice);
            showToastRef.current(tCallsRef.current.recvOnlyNotice, 'info');
          } else if (withVideo && !acquired.videoGranted) {
            setVideoEnabled(false);
            setMediaError(tCallsRef.current.cameraFallbackNotice);
          }
        }

        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }

        const pc = pcRef.current;
        if (pc) {
          if (stream) {
            const existingSenders = pc.getSenders();
            for (const track of stream.getTracks()) {
              const alreadyAdded = existingSenders.some(
                (s) => s.track?.id === track.id,
              );
              if (!alreadyAdded) {
                pc.addTrack(track, stream);
              }
            }
          }
          if (!stream || stream.getAudioTracks().length === 0) {
            ensureRecvOnlyTransceivers(pc, withVideo);
          }
        }
        return stream;
      };

      const pending = runAttach().finally(() => {
        if (attachInFlightRef.current === pending) {
          attachInFlightRef.current = null;
        }
      });
      attachInFlightRef.current = pending;
      return pending;
    },
    [ensureRecvOnlyTransceivers],
  );

  const sendOfferNow = useCallback(
    async (iceRestart = false) => {
      const pc = pcRef.current;
      const channel = channelRef.current;
      if (!pc || !channel || !channelSubscribedRef.current) {
        console.info(
          `[call] deferring offer pc=${Boolean(pc)} subscribed=${channelSubscribedRef.current}`,
        );
        return;
      }
      if (offerInFlightRef.current) return;
      if (pc.signalingState !== 'stable') {
        console.warn(`[call] skip offer in signalingState=${pc.signalingState}`);
        return;
      }
      offerInFlightRef.current = true;
      try {
        console.info(
          `[call] creating offer callId=${callRef.current.id} iceRestart=${iceRestart}`,
        );
        setUiPhase('connecting');
        const offer = await pc.createOffer(
          iceRestart ? { iceRestart: true } : undefined,
        );
        await pc.setLocalDescription(offer);
        const sendRes = await channel.send({
          type: 'broadcast',
          event: 'offer',
          payload: {
            from: currentUserId,
            sdp: pc.localDescription ?? offer,
            hasVideo: Boolean(localStreamRef.current?.getVideoTracks().length),
          },
        });
        console.info(`[call] offer broadcast result=${String(sendRes)}`);
      } catch (err) {
        console.error('[call] sendOffer error:', err);
        setUiPhase('failed');
        setMediaError(tCallsRef.current.connectionFailedRetry);
      } finally {
        offerInFlightRef.current = false;
      }
    },
    [currentUserId],
  );

  const sendReadyPing = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || !channelSubscribedRef.current) return;
    console.info(`[call] sending ready callId=${callRef.current.id}`);
    void channel.send({
      type: 'broadcast',
      event: 'ready',
      payload: { from: currentUserId },
    });
  }, [currentUserId]);

  const startReadyBeacon = useCallback(() => {
    stopReadyBeacon();
    sendReadyPing();
    let ticks = 0;
    readyBeaconTimerRef.current = window.setInterval(() => {
      ticks += 1;
      const pc = pcRef.current;
      if (pc?.remoteDescription || ticks >= 8) {
        stopReadyBeacon();
        return;
      }
      sendReadyPing();
    }, 1500);
  }, [sendReadyPing, stopReadyBeacon]);

  // Persistent single RTCPeerConnection + Realtime Broadcast channel per call.id
  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabaseBrowserClient();
    const currentCall = callRef.current;
    console.info(
      `[call] init callId=${currentCall.id} role=${isCaller ? 'caller' : 'callee'} status=${currentCall.status} hasVideo=${currentCall.hasVideo}`,
    );

    const startConnectGuard = () => {
      stopConnectTimeout();
      connectTimeoutRef.current = window.setTimeout(() => {
        if (cancelled) return;
        const pc = pcRef.current;
        const connected =
          pc?.connectionState === 'connected' ||
          pc?.iceConnectionState === 'connected' ||
          pc?.iceConnectionState === 'completed';
        if (!connected && callRef.current.status === 'active') {
          console.warn(
            `[call] connection guard timeout (20s) ice=${pc?.iceConnectionState} conn=${pc?.connectionState}`,
          );
          setUiPhase('failed');
          setMediaError(tCallsRef.current.connectionFailedRetry);
        }
      }, 20_000);
    };

    const channel = supabase.channel(REALTIME_CHANNELS.call(currentCall.id), {
      config: { broadcast: { self: false } },
    });
    channelRef.current = channel;

    const flushCandidates = async (pc: RTCPeerConnection) => {
      const queued = [...pendingCandidatesRef.current];
      pendingCandidatesRef.current = [];
      if (queued.length > 0) {
        console.info(`[call] flushing ${queued.length} buffered ICE candidates`);
      }
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch (err) {
          console.warn('[call] addIceCandidate (buffered) failed:', err);
        }
      }
    };

    void (async () => {
      let iceServers = buildFallbackIceServers();
      const iceController = new AbortController();
      const iceTimer = window.setTimeout(() => iceController.abort(), 2500);
      try {
        const iceRes = await fetchCallIceServersApi(iceController.signal);
        if (iceRes.ok && iceRes.data.iceServers.length > 0) {
          iceServers = iceRes.data.iceServers;
        } else if (!iceRes.ok) {
          console.warn('[call] /api/v1/calls/ice failed, using fallback STUN/TURN:', iceRes.error);
        }
      } finally {
        window.clearTimeout(iceTimer);
      }

      if (cancelled) return;
      console.info(
        `[call] creating RTCPeerConnection iceServers=${iceServers.length}`,
      );
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      const remoteVideoStream = new MediaStream();
      const remoteAudioStream = new MediaStream();
      remoteVideoStreamRef.current = remoteVideoStream;
      remoteAudioStreamRef.current = remoteAudioStream;

      pc.ontrack = (event) => {
        console.info(
          `[call] ontrack kind=${event.track.kind} readyState=${event.track.readyState}`,
        );
        if (event.track.kind === 'video') {
          if (
            !remoteVideoStream.getTracks().some((tr) => tr.id === event.track.id)
          ) {
            remoteVideoStream.addTrack(event.track);
          }
          setPeerVideoEnabled(true);
          event.track.onended = () => setPeerVideoEnabled(false);
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = remoteVideoStream;
            void remoteVideoRef.current.play().catch(() => {});
          }
        } else {
          if (
            !remoteAudioStream.getTracks().some((tr) => tr.id === event.track.id)
          ) {
            remoteAudioStream.addTrack(event.track);
          }
          if (remoteAudioRef.current) {
            const audioEl = remoteAudioRef.current;
            audioEl.srcObject = remoteAudioStream;
            audioEl.muted = !speakerEnabledRef.current;
            void applyAudioOutputSink(audioEl).finally(() => {
              void audioEl.play().catch((err) => {
                console.warn('[call] remote audio play blocked:', err);
              });
            });
          }
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && channelRef.current && channelSubscribedRef.current) {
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

      pc.onsignalingstatechange = () => {
        console.info(`[call] signalingState=${pc.signalingState}`);
      };

      pc.oniceconnectionstatechange = () => {
        if (cancelled) return;
        const iceState = pc.iceConnectionState;
        console.info(`[call] iceConnectionState=${iceState}`);
        if (iceState === 'connected' || iceState === 'completed') {
          stopConnectTimeout();
          setUiPhase('connected');
          setMediaError(null);
        } else if (iceState === 'checking') {
          setUiPhase('connecting');
        } else if (iceState === 'failed') {
          stopConnectTimeout();
          setUiPhase('failed');
          setMediaError(tCallsRef.current.connectionFailedRetry);
        }
      };

      pc.onconnectionstatechange = () => {
        if (cancelled) return;
        const state = pc.connectionState;
        console.info(`[call] connectionState=${state}`);
        if (state === 'connected') {
          stopConnectTimeout();
          setUiPhase('connected');
          setMediaError(null);
        } else if (state === 'connecting') {
          setUiPhase('connecting');
        } else if (state === 'failed' || state === 'disconnected') {
          setUiPhase('failed');
          setMediaError(tCallsRef.current.connectionFailedRetry);
        }
      };

      const applyOfferAndSendAnswer = async (data: {
        from?: string;
        sdp: RTCSessionDescriptionInit;
        hasVideo?: boolean;
      }) => {
        console.info(`[call] applying offer hasVideo=${data.hasVideo}`);
        stopReadyBeacon();
        startConnectGuard();
        setUiPhase('connecting');
        try {
          if (!localStreamRef.current && !isCaller) {
            await attachLocalTracksToPc(Boolean(callRef.current.hasVideo));
          } else if (
            !localStreamRef.current ||
            localStreamRef.current.getAudioTracks().length === 0
          ) {
            ensureRecvOnlyTransceivers(pc, Boolean(callRef.current.hasVideo));
          }
          if (data.hasVideo !== undefined) {
            setPeerVideoEnabled(Boolean(data.hasVideo));
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushCandidates(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const res = await channel.send({
            type: 'broadcast',
            event: 'answer',
            payload: {
              from: currentUserId,
              sdp: pc.localDescription ?? answer,
              hasVideo: Boolean(
                localStreamRef.current?.getVideoTracks().length,
              ),
            },
          });
          console.info(`[call] answer-sent callId=${callRef.current.id} result=${String(res)}`);
        } catch (err) {
          console.error('[call] handle offer error:', err);
          setUiPhase('failed');
          setMediaError(tCallsRef.current.connectionFailedRetry);
        }
      };
      applyOfferRef.current = applyOfferAndSendAnswer;

      channel
        .on('broadcast', { event: 'ready' }, ({ payload }) => {
          const data = payload as { from?: string };
          if (data?.from === currentUserId) return;
          console.info(`[call] received ready from=${data?.from}`);
          peerReadyRef.current = true;
          if (isCaller) {
            if (callRef.current.status === 'ringing') {
              onCallUpdatedRef.current({ ...callRef.current, status: 'active' });
            }
            setUiPhase('connecting');
            startConnectGuard();
            void attachLocalTracksToPc(Boolean(callRef.current.hasVideo)).then(
              () => sendOfferNow(false),
            );
          }
        })
        .on('broadcast', { event: 'offer' }, async ({ payload }) => {
          const data = payload as {
            from?: string;
            sdp?: RTCSessionDescriptionInit;
            hasVideo?: boolean;
          };
          if (!data?.sdp || data.from === currentUserId) return;
          if (!isCaller && callRef.current.status === 'ringing') {
            // Save early offer so accepting answers immediately without waiting for re-broadcast
            console.info('[call] buffered early offer while still ringing');
            earlyOfferRef.current = {
              from: data.from,
              sdp: data.sdp,
              hasVideo: data.hasVideo,
            };
            return;
          }
          earlyOfferRef.current = null;
          await applyOfferAndSendAnswer({
            from: data.from,
            sdp: data.sdp,
            hasVideo: data.hasVideo,
          });
        })
        .on('broadcast', { event: 'answer' }, async ({ payload }) => {
          const data = payload as {
            from?: string;
            sdp?: RTCSessionDescriptionInit;
            hasVideo?: boolean;
          };
          if (!data?.sdp || data.from === currentUserId) return;
          console.info(`[call] received answer hasVideo=${data.hasVideo}`);
          try {
            if (data.hasVideo !== undefined) {
              setPeerVideoEnabled(Boolean(data.hasVideo));
            }
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushCandidates(pc);
          } catch (err) {
            console.error('[call] handle answer error:', err);
            setUiPhase('failed');
            setMediaError(tCallsRef.current.connectionFailedRetry);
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
            console.info(
              `[call] buffered remote ICE candidate count=${pendingCandidatesRef.current.length}`,
            );
            return;
          }
          try {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } catch (err) {
            console.warn('[call] addIceCandidate failed:', err);
          }
        })
        .on('broadcast', { event: 'media-state' }, ({ payload }) => {
          const data = payload as { from?: string; videoEnabled?: boolean };
          if (data.from === currentUserId) return;
          if (typeof data.videoEnabled === 'boolean') {
            setPeerVideoEnabled(data.videoEnabled);
          }
        })
        .on('broadcast', { event: 'hangup' }, ({ payload }) => {
          const data = payload as { by?: string; reason?: string };
          console.info(`[call] received hangup by=${data?.by} reason=${data?.reason}`);
          if (!cancelled) {
            cleanupMediaAndRtc();
            onCloseRef.current();
          }
        });

      if (isCaller || currentCall.status === 'active') {
        await attachLocalTracksToPc(Boolean(currentCall.hasVideo));
      }

      if (cancelled) return;
      await syncSupabaseRealtimeAuth(supabase);
      if (cancelled) return;

      channel.subscribe((status) => {
        if (cancelled) return;
        console.info(`[call] signaling channel status=${status}`);
        channelSubscribedRef.current = status === 'SUBSCRIBED';
        if (status === 'SUBSCRIBED') {
          if (!isCaller && callRef.current.status === 'active') {
            startConnectGuard();
            void attachLocalTracksToPc(Boolean(callRef.current.hasVideo)).then(
              () => {
                if (earlyOfferRef.current && applyOfferRef.current) {
                  const buffered = earlyOfferRef.current;
                  earlyOfferRef.current = null;
                  void applyOfferRef.current(buffered);
                } else {
                  startReadyBeacon();
                }
              },
            );
          } else if (
            isCaller &&
            (callRef.current.status === 'active' || peerReadyRef.current)
          ) {
            startConnectGuard();
            void attachLocalTracksToPc(Boolean(callRef.current.hasVideo)).then(
              () => sendOfferNow(false),
            );
          }
        }
      });
    })();

    return () => {
      cancelled = true;
      channelRef.current = null;
      channelSubscribedRef.current = false;
      applyOfferRef.current = null;
      earlyOfferRef.current = null;
      void supabase.removeChannel(channel);
      cleanupMediaAndRtc();
    };
  }, [
    attachLocalTracksToPc,
    call.id,
    cleanupMediaAndRtc,
    currentUserId,
    ensureRecvOnlyTransceivers,
    isCaller,
    sendOfferNow,
    startReadyBeacon,
    stopConnectTimeout,
    stopReadyBeacon,
  ]);

  const establishCallConnection = useCallback(
    async (opts: {
      withVideo: boolean;
      iceRestart?: boolean;
      overrideActive?: boolean;
    }) => {
      await attachLocalTracksToPc(opts.withVideo);

      if (
        !isCaller &&
        (callRef.current.status === 'active' || opts.overrideActive)
      ) {
        if (earlyOfferRef.current && applyOfferRef.current) {
          const buffered = earlyOfferRef.current;
          earlyOfferRef.current = null;
          await applyOfferRef.current(buffered);
        } else if (channelSubscribedRef.current) {
          startReadyBeacon();
        }
      } else if (isCaller) {
        await sendOfferNow(Boolean(opts.iceRestart));
      }
    },
    [attachLocalTracksToPc, isCaller, sendOfferNow, startReadyBeacon],
  );

  // React to DB status transition ringing -> active without destroying RTCPeerConnection
  useEffect(() => {
    if (call.status !== 'active') return;
    console.info(`[call] session became active role=${isCaller ? 'caller' : 'callee'}`);

    if (!isCaller) {
      const connectTimer = window.setTimeout(() => {
        void establishCallConnection({
          withVideo: Boolean(call.hasVideo),
          iceRestart: false,
          overrideActive: true,
        });
      }, 0);

      const syncFallbackTimer = window.setTimeout(() => {
        const pc = pcRef.current;
        if (!pc?.remoteDescription && callRef.current.status === 'active') {
          void listCallsApi().then((res) => {
            if (!res.ok) return;
            const latest = res.data.find((c) => c.id === callRef.current.id);
            if (!latest || latest.status === 'ended' || latest.status === 'declined') {
              cleanupMediaAndRtc();
              onCloseRef.current();
            }
          });
        }
      }, 2500);
      return () => {
        window.clearTimeout(connectTimer);
        window.clearTimeout(syncFallbackTimer);
      };
    } else if (peerReadyRef.current && channelSubscribedRef.current) {
      const callerConnectTimer = window.setTimeout(() => {
        void establishCallConnection({
          withVideo: Boolean(call.hasVideo),
          iceRestart: false,
        });
      }, 0);
      return () => {
        window.clearTimeout(callerConnectTimer);
      };
    }
  }, [
    call.hasVideo,
    call.status,
    cleanupMediaAndRtc,
    establishCallConnection,
    isCaller,
  ]);

  const handleRetryConnection = async () => {
    console.info('[call] user requested ICE/offer retry');
    setBusyAction(true);
    setMediaError(null);
    setUiPhase('connecting');
    const hardResetTimer = window.setTimeout(() => {
      setBusyAction(false);
    }, 12_000);
    try {
      await establishCallConnection({
        withVideo: videoEnabled,
        iceRestart: true,
      });
    } catch {
      setMediaError(tCallsRef.current.connectionFailedRetry);
      setUiPhase('failed');
    } finally {
      window.clearTimeout(hardResetTimer);
      setBusyAction(false);
    }
  };

  const handleAccept = async () => {
    if (busyAction) return;
    console.info(`[call] handleAccept start callId=${call.id}`);
    setBusyAction(true);
    setMediaError(null);

    const hardResetTimer = window.setTimeout(() => {
      setBusyAction(false);
    }, 12_000);

    const controller = new AbortController();
    const abortTimer = window.setTimeout(() => controller.abort(), 10_000);
    try {
      console.info(`[call] before-accept-request callId=${call.id}`);
      const res = await updateCallActionApi(
        call.id,
        'accept',
        undefined,
        controller.signal,
      );
      console.info(
        `[call] accept-response ok=${res.ok}${res.ok ? ` status=${res.data.status}` : ` code=${res.error.code} msg=${res.error.message}`}`,
      );

      if (!res.ok) {
        prewarmedStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        prewarmedStreamRef.current = null;

        if (!controller.signal.aborted) {
          const checkRes = await listCallsApi().catch(() => null);
          const stillOpen = checkRes?.ok
            ? checkRes.data.find(
                (c) =>
                  c.id === call.id &&
                  (c.status === 'ringing' || c.status === 'active'),
              )
            : undefined;
          if (checkRes?.ok && !stillOpen) {
            cleanupMediaAndRtc();
            onClose();
            return;
          }
        }

        const errText = `${res.error.code || 'ERROR'}: ${res.error.message || t.calls.connectionFailedRetry}`;
        showToast(errText, 'error');
        setMediaError(errText);
        setUiPhase('failed');
        return;
      }

      callRef.current = res.data;
      setUiPhase('connecting');
      onCallUpdated(res.data);

      // Non-blocking remote audio unlock & speaker sink routing (never blocks accept)
      if (remoteAudioRef.current) {
        const audioEl = remoteAudioRef.current;
        audioEl.muted = !speakerEnabled;
        void applyAudioOutputSink(audioEl)
          .then(() => audioEl.play().catch(() => {}))
          .catch(() => {});
      }

      await establishCallConnection({
        withVideo: Boolean(res.data.hasVideo),
        iceRestart: false,
        overrideActive: true,
      });
    } catch (err) {
      console.error('[call] accept API exception:', err);
      const errText =
        err instanceof Error && err.message
          ? `ACCEPT_ERROR: ${err.message}`
          : t.calls.connectionFailedRetry;
      showToast(errText, 'error');
      setMediaError(errText);
      setUiPhase('failed');
    } finally {
      window.clearTimeout(abortTimer);
      window.clearTimeout(hardResetTimer);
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
      const camStream = await timedGetUserMedia({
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

  const handleToggleMic = async () => {
    const existingAudio = localStreamRef.current?.getAudioTracks() ?? [];
    if (micMuted && existingAudio.length === 0) {
      const acquired = await acquireCallMediaStreamSafe(
        false,
        callFacingModeRef.current,
      );
      if (acquired.audioGranted && acquired.stream) {
        const audioTrack = acquired.stream.getAudioTracks()[0];
        if (audioTrack) {
          if (!localStreamRef.current) {
            localStreamRef.current = new MediaStream();
          }
          localStreamRef.current.addTrack(audioTrack);
          const pc = pcRef.current;
          if (pc) {
            const audioSender = pc
              .getSenders()
              .find((s) => s.track?.kind === 'audio' || !s.track);
            if (audioSender) {
              await audioSender.replaceTrack(audioTrack);
            } else {
              pc.addTrack(audioTrack, localStreamRef.current);
            }
          }
          setMicMuted(false);
          setMediaError(null);
          return;
        }
      }
      setMediaError(tCallsRef.current.recvOnlyNotice);
      return;
    }

    const nextMuted = !micMuted;
    setMicMuted(nextMuted);
    existingAudio.forEach((track) => {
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
      const camStream = await timedGetUserMedia({
        video: {
          facingMode: { ideal: callFacingModeRef.current },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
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
        await sendOfferNow(false);
      }

      setVideoEnabled(true);
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'media-state',
        payload: { from: currentUserId, videoEnabled: true },
      });
    } catch {
      setMediaError(tCallsRef.current.cameraFallbackNotice);
    }
  };

  const phaseText =
    call.status === 'ringing'
      ? isCaller
        ? t.calls.callingStatus
        : t.calls.incomingStatus
      : uiPhase === 'connected'
        ? `${t.calls.connected} · ${formatCallDuration(elapsedSec)}`
        : uiPhase === 'failed'
          ? t.calls.connectionFailedRetry
          : t.calls.connecting;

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
            {phaseText}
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
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                uiPhase === 'connected'
                  ? 'bg-emerald-400'
                  : uiPhase === 'failed'
                    ? 'bg-rose-400'
                    : 'animate-pulse bg-amber-300'
              }`}
            />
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
                muted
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

          <div className="mt-2 flex items-center gap-2">
            <p
              className={`font-mono text-sm font-medium ${
                uiPhase === 'failed'
                  ? 'text-rose-300'
                  : uiPhase === 'connected'
                    ? 'text-emerald-300'
                    : 'text-amber-200'
              }`}
            >
              {phaseText}
            </p>
            {uiPhase === 'failed' && call.status === 'active' ? (
              <button
                type="button"
                onClick={() => void handleRetryConnection()}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-white/15 px-2.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>{t.calls.retryConnection}</span>
              </button>
            ) : null}
          </div>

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
                onClick={() => void handleToggleMic()}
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

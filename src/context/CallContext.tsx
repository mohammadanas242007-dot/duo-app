import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { sanitizeId } from '../lib/imageUtils';
import type { CallSession, CallType } from '../lib/types';
import { useAuth } from './AuthContext';

export type CallPhase = 'idle' | 'calling' | 'incoming' | 'connecting' | 'connected';

interface CallContextValue {
  callPhase: CallPhase;
  activeCall: CallSession | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
  facingMode: 'user' | 'environment';
  callSeconds: number;
  callNotice: string;
  clearNotice: () => void;
  startCall: (type: CallType) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleVideo: () => void;
  switchCamera: () => Promise<void>;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  ],
};

const CallContext = createContext<CallContextValue | null>(null);

function createGentleToneLoop(kind: 'incoming' | 'outgoing'): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => undefined;

  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let stopped = false;

  try {
    ctx = new AudioCtx();
  } catch {
    return () => undefined;
  }

  const playChime = () => {
    if (stopped || !ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const notes = kind === 'incoming' ? [523.25, 659.25] : [440];
    notes.forEach((freq, i) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + i * 0.22;
      const dur = kind === 'incoming' ? 0.35 : 0.45;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.045, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });
  };

  playChime();
  timer = window.setInterval(playChime, kind === 'incoming' ? 1900 : 2400);

  return () => {
    stopped = true;
    if (timer !== null) window.clearInterval(timer);
    void ctx?.close().catch(() => undefined);
  };
}

function formatCallNoticeDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { accessState, firebaseUser, me, role } = useAuth();

  const [callPhase, setCallPhase] = useState<CallPhase>('idle');
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [callSeconds, setCallSeconds] = useState(0);
  const [callNotice, setCallNotice] = useState('');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<CallSession | null>(null);
  const callPhaseRef = useRef<CallPhase>('idle');
  const callSecondsRef = useRef(0);
  const unsubCallRef = useRef<Array<() => void>>([]);
  const stopToneRef = useRef<(() => void) | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const noticeTimerRef = useRef<number | null>(null);

  activeCallRef.current = activeCall;
  callPhaseRef.current = callPhase;
  callSecondsRef.current = callSeconds;

  const showNotice = useCallback((msg: string) => {
    setCallNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setCallNotice(''), 3500);
  }, []);

  const clearNotice = useCallback(() => setCallNotice(''), []);

  const stopRingtone = useCallback(() => {
    stopToneRef.current?.();
    stopToneRef.current = null;
  }, []);

  const cleanupCall = useCallback(
    (notice?: string) => {
      stopRingtone();
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      unsubCallRef.current.forEach((u) => u());
      unsubCallRef.current = [];

      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }

      pendingIceRef.current = [];
      setLocalStream(null);
      setRemoteStream(null);
      setActiveCall(null);
      setCallPhase('idle');
      setMuted(false);
      setVideoOff(false);
      setCallSeconds(0);
      if (notice) showNotice(notice);
    },
    [showNotice, stopRingtone]
  );

  // Ringtone playback for incoming/outgoing ringing states
  useEffect(() => {
    stopRingtone();
    if (callPhase === 'incoming') {
      stopToneRef.current = createGentleToneLoop('incoming');
    } else if (callPhase === 'calling') {
      stopToneRef.current = createGentleToneLoop('outgoing');
    }
    return () => stopRingtone();
  }, [callPhase, stopRingtone]);

  // Call timer
  useEffect(() => {
    if (callPhase !== 'connected') return;
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callPhase]);

  // Listen for incoming calls globally across every tab
  useEffect(() => {
    if (accessState !== 'authorized' || !firebaseUser) return;
    const q = query(collection(db, 'calls'), orderBy('createdAt', 'desc'), limit(3));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (callPhaseRef.current !== 'idle') return;
        const now = Date.now();
        for (const docSnap of snap.docs) {
          const data = docSnap.data() as Omit<CallSession, 'id'>;
          if (data.status !== 'ringing') continue;
          if (data.callerId === firebaseUser.uid) continue;
          const createdMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : now;
          if (now - createdMs > 55_000) continue;
          window.dispatchEvent(new Event('duo-local-pause-music'));
          setActiveCall({ id: docSnap.id, ...data });
          setCallPhase('incoming');
          return;
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'calls');
      }
    );
    return () => unsub();
  }, [accessState, firebaseUser]);

  // If currently viewing incoming ringing call and caller cancels it, dismiss cleanly
  useEffect(() => {
    if (callPhase !== 'incoming' || !activeCall) return;
    const unsub = onSnapshot(doc(db, 'calls', activeCall.id), (snap) => {
      if (!snap.exists()) {
        cleanupCall();
        return;
      }
      const st = snap.data()?.status as CallSession['status'] | undefined;
      if (st && st !== 'ringing') {
        cleanupCall(st === 'missed' ? 'Missed call' : undefined);
      }
    });
    return () => unsub();
  }, [callPhase, activeCall?.id, cleanupCall]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const c of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const acquireMedia = useCallback(
    async (type: CallType, facing: 'user' | 'environment' = 'user'): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        showNotice('Calls are not supported in this browser.');
        return null;
      }
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: type === 'video' ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        });
      } catch {
        showNotice(
          type === 'video'
            ? 'Please allow camera and microphone access in your browser to start a video call.'
            : 'Please allow microphone access in your browser to start an audio call.'
        );
        return null;
      }
    },
    [showNotice]
  );

  const createPeer = useCallback(
    (callId: string, isCaller: boolean, stream: MediaStream) => {
      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;

      const remote = new MediaStream();
      setRemoteStream(remote);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remote.addTrack(track);
        });
        // Trigger state clone so React re-binds srcObject if needed
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      const myCandCol = isCaller ? 'callerCandidates' : 'calleeCandidates';
      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const json = JSON.stringify(event.candidate.toJSON());
        if (json.length > 2000) return;
        void addDoc(collection(db, 'calls', callId, myCandCol), {
          candidate: json,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          stopRingtone();
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
          setCallPhase('connected');
        } else if (pc.connectionState === 'failed') {
          cleanupCall('Connection lost.');
        }
      };

      return pc;
    },
    [cleanupCall, stopRingtone]
  );

  const startCall = useCallback(
    async (type: CallType) => {
      if (!firebaseUser || callPhaseRef.current !== 'idle') return;
      window.dispatchEvent(new Event('duo-local-pause-music'));

      const stream = await acquireMedia(type, 'user');
      if (!stream) return;

      localStreamRef.current = stream;
      setLocalStream(stream);
      setMuted(false);
      setVideoOff(false);
      setFacingMode('user');

      const callId = sanitizeId(`call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      const pc = createPeer(callId, true, stream);

      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: type === 'video',
        });
        await pc.setLocalDescription(offer);

        const callerName = (me?.displayName || (role === 'owner' ? 'Anas' : 'Partner')).slice(0, 40);
        const callPayload = {
          callerId: firebaseUser.uid,
          callerName,
          type,
          status: 'ringing' as const,
          offer: JSON.stringify(offer),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(doc(db, 'calls', callId), callPayload);
        setActiveCall({
          id: callId,
          callerId: firebaseUser.uid,
          callerName,
          type,
          status: 'ringing',
          offer: callPayload.offer,
          createdAt: null,
          updatedAt: null,
        });
        setCallPhase('calling');

        // Auto-miss after 45 seconds if unanswered
        ringTimeoutRef.current = window.setTimeout(() => {
          if (callPhaseRef.current === 'calling') {
            void updateDoc(doc(db, 'calls', callId), {
              status: 'missed',
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
            cleanupCall('No answer');
          }
        }, 45_000);

        const unsubDoc = onSnapshot(doc(db, 'calls', callId), (snap) => {
          if (!snap.exists()) {
            cleanupCall();
            return;
          }
          const data = snap.data() as CallSession;
          if (data.status === 'declined') {
            cleanupCall('Call declined');
            return;
          }
          if (data.status === 'ended' || data.status === 'missed') {
            const dur = callSecondsRef.current;
            cleanupCall(dur > 0 ? `Call ended · ${formatCallNoticeDuration(dur)}` : 'Call ended');
            return;
          }
          if (data.answer && !pc.currentRemoteDescription) {
            try {
              const desc = JSON.parse(data.answer) as RTCSessionDescriptionInit;
              void pc.setRemoteDescription(new RTCSessionDescription(desc)).then(() => {
                setCallPhase('connecting');
                void flushPendingIce(pc);
              });
            } catch {
              cleanupCall('Could not connect call.');
            }
          }
        });

        const unsubCands = onSnapshot(
          query(collection(db, 'calls', callId, 'calleeCandidates'), limit(80)),
          (snap) => {
            snap.docChanges().forEach((change) => {
              if (change.type !== 'added') return;
              const raw = String(change.doc.data()?.candidate || '');
              if (!raw) return;
              try {
                const cand = JSON.parse(raw) as RTCIceCandidateInit;
                if (pc.currentRemoteDescription) {
                  void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
                } else {
                  pendingIceRef.current.push(cand);
                }
              } catch {
                // Ignore malformed candidate
              }
            });
          }
        );

        unsubCallRef.current = [unsubDoc, unsubCands];
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `calls/${callId}`);
        cleanupCall('Could not start call.');
      }
    },
    [acquireMedia, cleanupCall, createPeer, firebaseUser, flushPendingIce, me?.displayName, role]
  );

  const acceptCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call || callPhaseRef.current !== 'incoming') return;
    stopRingtone();
    window.dispatchEvent(new Event('duo-local-pause-music'));

    const stream = await acquireMedia(call.type, 'user');
    if (!stream) {
      await updateDoc(doc(db, 'calls', call.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
      cleanupCall();
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    setMuted(false);
    setVideoOff(false);
    setFacingMode('user');
    setCallPhase('connecting');

    const pc = createPeer(call.id, false, stream);
    try {
      const offer = JSON.parse(call.offer) as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await updateDoc(doc(db, 'calls', call.id), {
        status: 'active',
        answer: JSON.stringify(answer),
        updatedAt: serverTimestamp(),
      });

      void flushPendingIce(pc);

      const unsubDoc = onSnapshot(doc(db, 'calls', call.id), (snap) => {
        if (!snap.exists()) {
          cleanupCall();
          return;
        }
        const st = snap.data()?.status as CallSession['status'] | undefined;
        if (st === 'ended' || st === 'missed' || st === 'declined') {
          const dur = callSecondsRef.current;
          cleanupCall(dur > 0 ? `Call ended · ${formatCallNoticeDuration(dur)}` : 'Call ended');
        }
      });

      const unsubCands = onSnapshot(
        query(collection(db, 'calls', call.id, 'callerCandidates'), limit(80)),
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const raw = String(change.doc.data()?.candidate || '');
            if (!raw) return;
            try {
              const cand = JSON.parse(raw) as RTCIceCandidateInit;
              if (pc.currentRemoteDescription) {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
              } else {
                pendingIceRef.current.push(cand);
              }
            } catch {
              // Ignore malformed candidate
            }
          });
        }
      );

      unsubCallRef.current = [unsubDoc, unsubCands];
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `calls/${call.id}`);
      cleanupCall('Could not answer call.');
    }
  }, [acquireMedia, cleanupCall, createPeer, flushPendingIce, stopRingtone]);

  const declineCall = useCallback(async () => {
    const call = activeCallRef.current;
    cleanupCall();
    if (call) {
      await updateDoc(doc(db, 'calls', call.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }, [cleanupCall]);

  const endCall = useCallback(async () => {
    const call = activeCallRef.current;
    const dur = callSecondsRef.current;
    cleanupCall(dur > 0 ? `Call ended · ${formatCallNoticeDuration(dur)}` : 'Call ended');
    if (call) {
      await updateDoc(doc(db, 'calls', call.id), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }, [cleanupCall]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  }, [muted]);

  const toggleVideo = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !videoOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setVideoOff(next);
  }, [videoOff]);

  const switchCamera = useCallback(async () => {
    const call = activeCallRef.current;
    const pc = pcRef.current;
    const stream = localStreamRef.current;
    if (!call || call.type !== 'video' || !pc || !stream || !navigator.mediaDevices?.getUserMedia) return;

    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !videoOff;

      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);

      stream.getVideoTracks().forEach((old) => {
        old.stop();
        stream.removeTrack(old);
      });
      stream.addTrack(newTrack);
      setFacingMode(nextFacing);
      setLocalStream(new MediaStream(stream.getTracks()));
    } catch {
      showNotice('Could not switch camera on this device.');
    }
  }, [facingMode, showNotice, videoOff]);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  const value = useMemo<CallContextValue>(
    () => ({
      callPhase,
      activeCall,
      localStream,
      remoteStream,
      muted,
      videoOff,
      facingMode,
      callSeconds,
      callNotice,
      clearNotice,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleVideo,
      switchCamera,
    }),
    [
      callPhase,
      activeCall,
      localStream,
      remoteStream,
      muted,
      videoOff,
      facingMode,
      callSeconds,
      callNotice,
      clearNotice,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleVideo,
      switchCamera,
    ]
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Heart,
  ImagePlus,
  Mic,
  Music2,
  Phone,
  Play,
  Send,
  Smile,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { useMusic } from '../context/MusicContext';
import { db, DUO_ASSETS, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFile, formatChatTime, formatDuration, formatLastSeen } from '../lib/imageUtils';
import { isValidRemoteMediaUrl } from '../lib/mediaApi';
import type { ChatBackgroundId, ChatMessage, SongRef } from '../lib/types';
import { ChatCameraModal } from './ChatCameraModal';
import { ChatMediaDrawer, type MediaTrayTab } from './ChatMediaDrawer';
import { ChatVoiceBubble } from './ChatVoiceBubble';
import { ListenTogetherModal } from './ListenTogetherModal';
import {
  REACTION_EMOJIS,
  SafeImage,
  StickerIllustration,
} from './DuoIcons';

const photoCache = new Map<string, string>();

function ChatPhotoBubble({ photoId }: { photoId: string }) {
  const [dataUrl, setDataUrl] = useState<string>(() => photoCache.get(photoId) || '');
  const [loading, setLoading] = useState(!photoCache.has(photoId));
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!photoId) return;
    if (photoCache.has(photoId)) {
      setDataUrl(photoCache.get(photoId) || '');
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'chat_photos', photoId));
        if (active && snap.exists()) {
          const url = String(snap.data()?.dataUrl || '');
          if (url) {
            photoCache.set(photoId, url);
            setDataUrl(url);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [photoId]);

  if (loading) {
    return (
      <div className="w-52 h-52 rounded-2xl bg-[#F4E3E8] dark:bg-[#2F2328] animate-pulse" />
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setPreviewOpen(true)}
        className="block rounded-2xl overflow-hidden max-w-[260px] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B44D69]"
      >
        <SafeImage
          src={dataUrl}
          alt="Shared private photo"
          className="w-full max-h-[300px] object-cover"
          fallbackLabel="Photo unavailable"
        />
      </button>

      {previewOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewOpen(false)}
        >
          <button
            type="button"
            onClick={() => setPreviewOpen(false)}
            aria-label="Close photo preview"
            className="absolute top-[max(1.25rem,env(safe-area-inset-top))] right-5 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <SafeImage
            src={dataUrl}
            alt="Shared private photo preview"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </>
  );
}

function getChatSurfaceClass(bg: ChatBackgroundId): string {
  switch (bg) {
    case 'blush':
      return 'bg-gradient-to-b from-[#FDF2F5] via-[#FAF0F3] to-[#FBF5F2] dark:from-[#1B1316] dark:via-[#181214] dark:to-[#151012]';
    case 'linen':
      return 'bg-[#F8F3ED] dark:bg-[#191513]';
    case 'ivory':
      return 'bg-[#FFFDFB] dark:bg-[#141213]';
    case 'midnight':
      return 'bg-gradient-to-b from-[#231921] via-[#1C141A] to-[#161015]';
    case 'petals':
    default:
      return 'bg-[#FFFBF8] dark:bg-[#171114]';
  }
}

function isEmojiOnlyMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 24) return false;
  return /^[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\ufe0f\u20e3\s]+$/u.test(trimmed);
}

export function ChatView({ onOpenMusic }: { onOpenMusic: () => void }) {
  const { firebaseUser, me, partner, room, role, setTyping, chatTextSize, chatEmojiSize } = useAuth();
  const { musicState, playTrack } = useMusic();
  const { startCall, callPhase } = useCall();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [trayOpen, setTrayOpen] = useState(false);
  const [trayTab, setTrayTab] = useState<MediaTrayTab>('gif');
  const [activeMsgId, setActiveMsgId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pendingSong, setPendingSong] = useState<SongRef | null>(null);

  // Voice recording state (Instagram-style)
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [liveLevels, setLiveLevels] = useState<number[]>(() => Array(20).fill(18));

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markedReadRef = useRef<Set<string>>(new Set());

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recSamplesRef = useRef<number[]>([]);
  const recStartRef = useRef<number>(0);
  const recTimerRef = useRef<number | null>(null);
  const recRafRef = useRef<number | null>(null);
  const recAudioCtxRef = useRef<AudioContext | null>(null);
  const recDiscardRef = useRef<boolean>(false);

  const chatBg: ChatBackgroundId = room?.chatBackground ?? 'petals';
  const rawRoomPartnerName =
    room?.partnerName && room.partnerName.toLowerCase() !== 'my love'
      ? room.partnerName
      : 'My Favorite Person';
  const partnerName =
    partner?.displayName || (role === 'owner' ? rawRoomPartnerName : room?.ownerName || 'Anas');
  const partnerAvatar =
    partner?.photoUrl || (role === 'owner' ? DUO_ASSETS.avatarPartner : DUO_ASSETS.avatarAnas);

  // Real-time messages listener
  useEffect(() => {
    if (!firebaseUser) return;
    const q = query(collection(db, 'messages'), orderBy('createdAt', 'desc'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .reverse();
        setMessages(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'messages');
      }
    );
    return unsubscribe;
  }, [firebaseUser]);

  // Mark partner's unread messages as seen ONLY when the chat is actually visible (like Instagram)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;

    const markVisibleUnread = () => {
      if (document.visibilityState !== 'visible') return;
      const unread = messages.filter(
        (m) => m.senderId !== uid && !m.readBy?.includes(uid) && !markedReadRef.current.has(m.id)
      );
      if (unread.length === 0) return;
      unread.slice(-12).forEach((m) => {
        markedReadRef.current.add(m.id);
        updateDoc(doc(db, 'messages', m.id), {
          readBy: arrayUnion(uid),
        }).catch(() => {
          markedReadRef.current.delete(m.id);
        });
      });
    };

    markVisibleUnread();
    document.addEventListener('visibilitychange', markVisibleUnread);
    return () => document.removeEventListener('visibilitychange', markVisibleUnread);
  }, [messages, firebaseUser?.uid]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, partner?.typing]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!typingTimerRef.current) {
      void setTyping(val.trim().length > 0);
    } else {
      clearTimeout(typingTimerRef.current);
      if (val.trim().length > 0) void setTyping(true);
    }
    typingTimerRef.current = setTimeout(() => {
      typingTimerRef.current = null;
      void setTyping(false);
    }, 1800);
  };

  const clearTyping = () => {
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    void setTyping(false);
  };

  const sendMessage = async (
    payload: Pick<ChatMessage, 'type' | 'text' | 'sticker' | 'photoId' | 'songRef' | 'voiceId' | 'voiceDuration'>
  ) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const docData: Record<string, unknown> = {
      senderId: uid,
      type: payload.type,
      text: payload.text.slice(0, 2000),
      sticker: payload.sticker.slice(0, 400),
      photoId: payload.photoId.slice(0, 128),
      reactions: {},
      readBy: [uid],
      createdAt: serverTimestamp(),
    };
    if (payload.songRef) {
      docData.songRef = payload.songRef;
    }
    if (payload.voiceId) {
      docData.voiceId = payload.voiceId.slice(0, 128);
      docData.voiceDuration = Math.max(0, Math.min(90, Number(payload.voiceDuration || 0)));
    }
    try {
      await setDoc(doc(db, 'messages', id), docData);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `messages/${id}`);
    }
  };

  const stopRecordingResources = () => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recRafRef.current !== null) {
      window.cancelAnimationFrame(recRafRef.current);
      recRafRef.current = null;
    }
    if (recAudioCtxRef.current) {
      void recAudioCtxRef.current.close().catch(() => undefined);
      recAudioCtxRef.current = null;
    }
    if (recStreamRef.current) {
      recStreamRef.current.getTracks().forEach((t) => t.stop());
      recStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      recDiscardRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      stopRecordingResources();
    };
  }, []);

  const downsampleWaveform = (raw: number[], target = 28): number[] => {
    if (raw.length === 0) {
      return [22, 34, 48, 30, 56, 70, 44, 62, 78, 52, 38, 60, 48, 34, 54, 68, 42, 30, 46, 58, 36, 26, 40, 52, 32, 24, 30, 20];
    }
    const out: number[] = [];
    for (let i = 0; i < target; i += 1) {
      const start = Math.floor((i * raw.length) / target);
      const end = Math.max(start + 1, Math.floor(((i + 1) * raw.length) / target));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end && j < raw.length; j += 1) {
        sum += raw[j];
        count += 1;
      }
      const avg = count > 0 ? sum / count : 20;
      out.push(Math.max(14, Math.min(100, Math.round(avg))));
    }
    return out;
  };

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not encode voice note.'));
      reader.readAsDataURL(blob);
    });

  const handleStartVoiceRecord = async () => {
    if (isRecording || sending) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setUploadError('Voice notes are not supported in this browser.');
      return;
    }

    setUploadError('');
    setTrayOpen(false);
    window.dispatchEvent(new Event('duo-local-pause-music'));

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      recStreamRef.current = stream;
      recChunksRef.current = [];
      recSamplesRef.current = [];
      recDiscardRef.current = false;

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = new MediaRecorder(stream, {
        ...(chosenMime ? { mimeType: chosenMime } : {}),
        audioBitsPerSecond: 24000,
      });
      recorderRef.current = recorder;

      // Real microphone amplitude sampling for Instagram-style dancing waveform
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          recAudioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          let lastSample = 0;

          const tick = (ts: number) => {
            if (!recAudioCtxRef.current) return;
            if (ts - lastSample > 85) {
              lastSample = ts;
              analyser.getByteFrequencyData(dataArr);
              let sum = 0;
              for (let i = 0; i < dataArr.length; i += 1) sum += dataArr[i];
              const avg = sum / Math.max(1, dataArr.length);
              const scaled = Math.max(14, Math.min(100, Math.round((avg / 145) * 100)));
              recSamplesRef.current.push(scaled);
              setLiveLevels((prev) => [...prev.slice(1), scaled]);
            }
            recRafRef.current = window.requestAnimationFrame(tick);
          };
          recRafRef.current = window.requestAnimationFrame(tick);
        } catch {
          // Graceful fallback if analyser unavailable
        }
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldDiscard = recDiscardRef.current;
        const chunks = recChunksRef.current;
        const samples = recSamplesRef.current;
        const mimeType = (recorder.mimeType || chosenMime || 'audio/webm').slice(0, 80);
        const durationSec = Math.max(1, Math.min(60, (Date.now() - recStartRef.current) / 1000));
        stopRecordingResources();
        setIsRecording(false);
        setRecordSeconds(0);
        setLiveLevels(Array(20).fill(18));

        if (shouldDiscard || chunks.length === 0) return;

        void (async () => {
          const uid = firebaseUser?.uid;
          if (!uid) return;
          setSending(true);
          try {
            const blob = new Blob(chunks, { type: mimeType });
            const audioData = await blobToDataUrl(blob);
            if (!audioData || audioData.length > 480000) {
              setUploadError('Voice note is too large. Please keep it under 55 seconds.');
              return;
            }
            const voiceId = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const waveform = downsampleWaveform(samples, 28);
            await setDoc(doc(db, 'chat_voices', voiceId), {
              ownerId: uid,
              audioData,
              mimeType,
              duration: Math.round(durationSec * 10) / 10,
              waveform,
              createdAt: serverTimestamp(),
            });
            await sendMessage({
              type: 'voice',
              text: '',
              sticker: '',
              photoId: '',
              voiceId,
              voiceDuration: Math.round(durationSec),
            });
          } catch {
            setUploadError('Could not send voice note. Please try again.');
          } finally {
            setSending(false);
          }
        })();
      };

      recStartRef.current = Date.now();
      setIsRecording(true);
      setRecordSeconds(0);
      recorder.start(250);

      recTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recStartRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= 60) {
          recDiscardRef.current = false;
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
        }
      }, 250);
    } catch {
      stopRecordingResources();
      setUploadError('Please allow microphone access in your browser to send voice notes.');
    }
  };

  const handleStopVoiceRecord = (discard: boolean) => {
    recDiscardRef.current = discard;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopRecordingResources();
      setIsRecording(false);
      setRecordSeconds(0);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft('');
    setTrayOpen(false);
    clearTyping();
    try {
      await sendMessage({ type: 'text', text, sticker: '', photoId: '' });
    } finally {
      setSending(false);
    }
  };

  const handleStickerSend = async (stickerIdOrUrl: string) => {
    setTrayOpen(false);
    await sendMessage({ type: 'sticker', text: '', sticker: stickerIdOrUrl, photoId: '' });
  };

  const handleGifSend = async (gifUrl: string) => {
    if (!isValidRemoteMediaUrl(gifUrl)) return;
    setTrayOpen(false);
    await sendMessage({ type: 'gif', text: '', sticker: gifUrl, photoId: '' });
  };

  const handleShareSong = async () => {
    if (!musicState?.trackId) {
      onOpenMusic();
      return;
    }
    setTrayOpen(false);
    await sendMessage({
      type: 'song',
      text: 'Listening to this together',
      sticker: '',
      photoId: '',
      songRef: {
        id: musicState.trackId,
        title: musicState.title,
        artist: musicState.artist,
        artwork: musicState.artwork,
        duration: musicState.duration,
        streamUrl: musicState.streamUrl,
      },
    });
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser) return;
    setUploadError('');
    setSending(true);
    try {
      const compressed = await compressImageFile(file, 1080, 350000, 0.8);
      const photoId = `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      photoCache.set(photoId, compressed);
      await setDoc(doc(db, 'chat_photos', photoId), {
        ownerId: firebaseUser.uid,
        dataUrl: compressed,
        createdAt: serverTimestamp(),
      });
      await sendMessage({
        type: 'photo',
        text: '',
        sticker: '',
        photoId,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not send this photo.');
    } finally {
      setSending(false);
    }
  };

  const handleSendCameraPhoto = async (dataUrl: string, caption: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setSending(true);
    setUploadError('');
    try {
      const photoId = `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      photoCache.set(photoId, dataUrl);
      await setDoc(doc(db, 'chat_photos', photoId), {
        ownerId: uid,
        dataUrl,
        createdAt: serverTimestamp(),
      });
      await sendMessage({
        type: 'photo',
        text: '',
        sticker: '',
        photoId,
      });
      if (caption.trim()) {
        await sendMessage({
          type: 'text',
          text: caption.trim(),
          sticker: '',
          photoId: '',
        });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not send photo.');
      throw err;
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    const nextReactions = { ...(msg.reactions || {}) };
    if (nextReactions[uid] === emoji) {
      delete nextReactions[uid];
    } else {
      nextReactions[uid] = emoji;
    }
    setActiveMsgId(null);
    try {
      await updateDoc(doc(db, 'messages', msg.id), {
        reactions: nextReactions,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `messages/${msg.id}`);
    }
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    setConfirmDeleteId(null);
    setActiveMsgId(null);
    try {
      await deleteDoc(doc(db, 'messages', msg.id));
      if (msg.photoId) {
        await deleteDoc(doc(db, 'chat_photos', msg.photoId)).catch(() => undefined);
      }
      if (msg.voiceId) {
        await deleteDoc(doc(db, 'chat_voices', msg.voiceId)).catch(() => undefined);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `messages/${msg.id}`);
    }
  };

  const statusLine = useMemo(() => {
    if (partner?.typing) return 'Typing…';
    if (partner?.online) return 'Online now';
    if (partner?.lastSeen) return formatLastSeen(partner.lastSeen);
    return role === 'owner' ? 'Waiting for your partner to join' : 'Your private space';
  }, [partner, role]);

  const isMidnight = chatBg === 'midnight';

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Compact Chat Header */}
      <header className="shrink-0 flex items-center justify-between gap-2.5 sm:gap-4 px-3.5 sm:px-5 pt-[max(0.875rem,env(safe-area-inset-top))] lg:pt-3.5 pb-3.5 bg-white/85 dark:bg-[#1D1619]/85 backdrop-blur-md border-b border-[#F0E1E6] dark:border-[#33262B]">
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          <div className="relative shrink-0">
            <SafeImage
              src={partnerAvatar}
              alt={partnerName}
              className="w-11 h-11 rounded-full object-cover ring-2 ring-[#F3DCE3] dark:ring-[#433037]"
            />
            {partner?.online && (
              <span
                className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#4F9A72] ring-2 ring-white dark:ring-[#1D1619]"
                title="Online now"
              />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold leading-tight text-[#2B1F23] dark:text-[#F8ECEF] truncate">
              {partnerName}
            </h2>
            <p className="text-xs text-[#786269] dark:text-[#C2ACB3] truncate">
              {statusLine}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void startCall('audio')}
            disabled={callPhase !== 'idle'}
            aria-label={`Audio call ${partnerName}`}
            title="Audio call"
            className="w-10 h-10 rounded-full bg-[#FBEFF2] dark:bg-[#2F2127] hover:bg-[#F5DFE5] dark:hover:bg-[#3A2830] disabled:opacity-45 text-[#8F354E] dark:text-[#F2BAC9] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Phone className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void startCall('video')}
            disabled={callPhase !== 'idle'}
            aria-label={`Video call ${partnerName}`}
            title="Video call"
            className="w-10 h-10 rounded-full bg-[#FBEFF2] dark:bg-[#2F2127] hover:bg-[#F5DFE5] dark:hover:bg-[#3A2830] disabled:opacity-45 text-[#8F354E] dark:text-[#F2BAC9] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Video className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleShareSong()}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-full bg-[#FBEFF2] dark:bg-[#2F2127] hover:bg-[#F5DFE5] dark:hover:bg-[#3A2830] px-3 sm:px-4 py-2 text-xs font-medium text-[#8F354E] dark:text-[#F2BAC9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Music2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{musicState?.trackId ? 'Share song' : 'Music room'}</span>
          </button>
        </div>
      </header>

      {/* Messages Canvas */}
      <div className={`relative flex-1 min-h-0 overflow-hidden ${getChatSurfaceClass(chatBg)}`}>
        {chatBg === 'petals' && (
          <div className="pointer-events-none absolute inset-0 opacity-65 dark:opacity-12">
            <SafeImage
              src={DUO_ASSETS.chatBackdrop}
              alt=""
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="relative z-10 h-full overflow-y-auto duo-scroll px-4 sm:px-6 py-5">
          <div className="max-w-3xl mx-auto space-y-3">
          {loading ? (
            <div className="py-16 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
              Opening your private chat…
            </div>
          ) : messages.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-[#FBEFF2] dark:bg-[#2B1F24] flex items-center justify-center text-[#B44D69] dark:text-[#EBA0B4]">
                <Heart className="w-7 h-7" />
              </div>
              <h3 className={`mt-4 font-display text-3xl font-semibold ${isMidnight ? 'text-[#F8ECEF]' : 'text-[#2B1F23] dark:text-[#F8ECEF]'}`}>
                Glad it&apos;s always you
              </h3>
              <p className={`mt-2 text-sm max-w-sm leading-relaxed ${isMidnight ? 'text-[#CAB4BC]' : 'text-[#786269] dark:text-[#B9A3AA]'}`}>
                A quiet little corner made just for you and {partnerName} — where every small moment feels a little closer.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const myUid = firebaseUser?.uid || '';
              const isMine = msg.senderId === myUid;
              const isLastMessage = idx === messages.length - 1;
              const isReadByPartner = Boolean(
                msg.readBy?.some((uid) => (partner?.uid ? uid === partner.uid : uid !== myUid))
              );
              const showInstagramReceipt = isMine && isLastMessage;
              const reactionEntries = Object.entries(msg.reactions || {}).filter(([, v]) => Boolean(v));
              const isOpen = activeMsgId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`duo-cv-row flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className={`group relative max-w-[82%] sm:max-w-[70%] flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                    {/* Quick Reaction Bar */}
                    {isOpen && (
                      <div
                        className={`mb-1.5 flex items-center gap-0.5 sm:gap-1 max-w-[calc(100vw-2rem)] overflow-x-auto duo-scroll rounded-full bg-white dark:bg-[#2A2024] border border-[#EED9E0] dark:border-[#423037] px-2 py-1 shadow-md z-20 ${
                          isMine ? 'self-end' : 'self-start'
                        }`}
                      >
                        {REACTION_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void handleToggleReaction(msg, em)}
                            className="w-8 h-8 rounded-full hover:bg-[#FBEFF2] dark:hover:bg-[#3A2830] flex items-center justify-center text-base transition-transform hover:scale-110 cursor-pointer"
                            aria-label={`React with ${em}`}
                          >
                            {em}
                          </button>
                        ))}
                        {isMine && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(msg.id)}
                            aria-label="Delete message"
                            className="w-8 h-8 rounded-full hover:bg-[#FCECEE] dark:hover:bg-[#44222A] text-[#9E3E58] dark:text-[#F29CB0] flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline Delete Confirmation */}
                    {confirmDeleteId === msg.id && (
                      <div className="mb-1.5 flex items-center gap-2 rounded-2xl bg-white dark:bg-[#2A2024] border border-[#ECCBD4] dark:border-[#4A3038] px-3 py-1.5 text-xs shadow-sm">
                        <span>Remove this message?</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(msg)}
                          className="font-semibold text-[#A12E48] dark:text-[#F59DB0] cursor-pointer"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[#786269] dark:text-[#B9A3AA] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {/* Message Content */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveMsgId(isOpen ? null : msg.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveMsgId(isOpen ? null : msg.id);
                        }
                      }}
                      className="cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B44D69] rounded-3xl"
                    >
                      {msg.type === 'gif' && isValidRemoteMediaUrl(msg.sticker) ? (
                        <div className="rounded-3xl overflow-hidden max-w-[240px] sm:max-w-[260px] shadow-xs bg-[#F7EFF2] dark:bg-[#261D20]">
                          <img
                            src={msg.sticker}
                            alt="Shared GIF"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full max-h-[260px] object-cover block"
                          />
                        </div>
                      ) : msg.type === 'sticker' ? (
                        isValidRemoteMediaUrl(msg.sticker) ? (
                          <img
                            src={msg.sticker}
                            alt="Shared sticker"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-36 h-36 sm:w-40 sm:h-40 object-contain drop-shadow-sm select-none"
                          />
                        ) : (
                          <StickerIllustration stickerId={msg.sticker} />
                        )
                      ) : msg.type === 'voice' && msg.voiceId ? (
                        <ChatVoiceBubble
                          voiceId={msg.voiceId}
                          fallbackDuration={msg.voiceDuration}
                          isMine={isMine}
                        />
                      ) : msg.type === 'photo' ? (
                        <div className="p-1.5 rounded-3xl bg-white/90 dark:bg-[#261D20] border border-[#F0DCE2] dark:border-[#3A2B30] shadow-xs">
                          <ChatPhotoBubble photoId={msg.photoId} />
                        </div>
                      ) : msg.type === 'song' && msg.songRef ? (
                        <div
                          className={`flex items-center gap-3 rounded-3xl p-3 min-w-[230px] border shadow-xs ${
                            isMine
                              ? 'bg-[#9E3E58] text-white border-[#8E334B]'
                              : 'bg-white dark:bg-[#261D20] text-[#2B1F23] dark:text-[#F8ECEF] border-[#EED9E0] dark:border-[#3A2B30]'
                          }`}
                        >
                          <SafeImage
                            src={msg.songRef.artwork}
                            alt={msg.songRef.title}
                            className="w-12 h-12 rounded-2xl object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">{msg.songRef.title}</p>
                            <p className={`text-xs truncate ${isMine ? 'text-white/80' : 'text-[#786269] dark:text-[#BFA8AF]'}`}>
                              {msg.songRef.artist} · {formatDuration(msg.songRef.duration)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (msg.songRef) {
                                setPendingSong(msg.songRef);
                              }
                            }}
                            aria-label={`Play ${msg.songRef.title}`}
                            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                              isMine
                                ? 'bg-white text-[#9E3E58]'
                                : 'bg-[#9E3E58] text-white'
                            }`}
                          >
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </button>
                        </div>
                      ) : isEmojiOnlyMessage(msg.text) ? (
                        <div
                          className="px-1 py-0.5 leading-[1.15] select-text"
                          style={{ fontSize: `${chatEmojiSize}px` }}
                        >
                          {msg.text}
                        </div>
                      ) : (
                        <div
                          style={{ fontSize: `${chatTextSize}px` }}
                          className={`px-4 py-2.5 rounded-3xl leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                            isMine
                              ? 'bg-[#9E3E58] text-white rounded-br-lg'
                              : isMidnight
                              ? 'bg-[#2C2029] text-[#F7ECEF] border border-[#3E2E3A] rounded-bl-lg'
                              : 'bg-white dark:bg-[#261D20] text-[#2B1F23] dark:text-[#F6ECEF] border border-[#F0DCE2] dark:border-[#3A2B30] rounded-bl-lg'
                          }`}
                        >
                          {msg.text}
                        </div>
                      )}
                    </div>

                    {/* Reactions */}
                    {reactionEntries.length > 0 && (
                      <div className={`-mt-2 flex items-center gap-1 px-1.5 z-10 ${isMine ? 'justify-end' : 'justify-start'}`}>
                        {reactionEntries.map(([uid, emoji]) => (
                          <button
                            key={uid}
                            type="button"
                            onClick={() => void handleToggleReaction(msg, emoji)}
                            className="h-6 min-w-[26px] px-1.5 rounded-full bg-white dark:bg-[#2D2126] border border-[#EED9E0] dark:border-[#423037] text-xs flex items-center justify-center shadow-xs cursor-pointer"
                            title={uid === me?.uid ? 'Tap to remove' : 'Reaction'}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Timestamp & Instagram-style Seen Receipt */}
                    <div
                      className={`mt-1 flex items-center gap-1.5 px-1 text-[11px] tabular-nums ${
                        isMidnight ? 'text-[#B9A0A8]' : 'text-[#877077] dark:text-[#A9929A]'
                      }`}
                    >
                      <span>{formatChatTime(msg.createdAt)}</span>
                    </div>

                    {showInstagramReceipt && (
                      <div
                        className={`mt-1 flex items-center justify-end gap-1.5 px-1 text-[11px] font-medium animate-duo-fade-in ${
                          isMidnight ? 'text-[#CBB5BD]' : 'text-[#7F676F] dark:text-[#BCA5AC]'
                        }`}
                      >
                        {isReadByPartner ? (
                          <>
                            <span>Seen</span>
                            <SafeImage
                              src={partnerAvatar}
                              alt={`Seen by ${partnerName}`}
                              className="w-4 h-4 rounded-full object-cover ring-1 ring-white dark:ring-[#1D1619]"
                            />
                          </>
                        ) : (
                          <span className="opacity-80">Sent</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {partner?.typing && (
            <div className="flex items-center gap-2 pt-1">
              <div className="rounded-3xl rounded-bl-lg bg-white dark:bg-[#261D20] border border-[#F0DCE2] dark:border-[#3A2B30] px-4 py-2.5 text-xs text-[#786269] dark:text-[#C5AEB5]">
                {partnerName} is typing…
              </div>
            </div>
          )}
          <div ref={bottomRef} className="h-2" />
          </div>
        </div>
      </div>

      {/* Instagram-style Searchable GIF / Sticker / Emoji Drawer */}
      <ChatMediaDrawer
        open={trayOpen}
        activeTab={trayTab}
        chatEmojiSize={chatEmojiSize}
        onChangeTab={setTrayTab}
        onPickEmoji={(em) => handleDraftChange(draft + em)}
        onSendSticker={(idOrUrl) => void handleStickerSend(idOrUrl)}
        onSendGif={(url) => void handleGifSend(url)}
        onClose={() => setTrayOpen(false)}
      />

      {/* Composer (Instagram DM pill layout for comfortable mobile typing) */}
      <div className="shrink-0 bg-white/95 dark:bg-[#1D1619]/95 backdrop-blur-md border-t border-[#F0E1E6] dark:border-[#33262B] px-2.5 sm:px-6 py-2.5 sm:py-3">
        {uploadError && (
          <p className="max-w-3xl mx-auto mb-2 text-xs text-[#9E2A3F] dark:text-[#F49EB0] px-2">
            {uploadError}
          </p>
        )}
        {isRecording ? (
          <div className="max-w-3xl mx-auto flex items-center gap-2 sm:gap-2.5 h-11 animate-duo-fade-in">
            <button
              type="button"
              onClick={() => handleStopVoiceRecord(true)}
              aria-label="Discard voice note"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#FCECEE] dark:bg-[#3A2229] text-[#A12E48] dark:text-[#F59DB0] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <div className="flex-1 min-w-0 h-11 rounded-full bg-[#FBEFF2] dark:bg-[#2C1F25] px-3.5 sm:px-4 flex items-center gap-2.5 sm:gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D1435C] animate-pulse shrink-0" />
              <span className="text-xs font-semibold tabular-nums text-[#8F354E] dark:text-[#F5C5D2] w-9 shrink-0">
                {formatDuration(recordSeconds)}
              </span>
              <div className="flex-1 min-w-0 flex items-center justify-between gap-[3px] h-6">
                {liveLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(16, lvl)}%` }}
                    className="flex-1 max-w-[4px] rounded-full bg-[#B44D69] dark:bg-[#F0AEC0] transition-[height] duration-100"
                  />
                ))}
              </div>
              <span className="text-[10px] text-[#8A6D76] dark:text-[#BBA4AC] hidden sm:inline shrink-0">
                1:00 max
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleStopVoiceRecord(false)}
              aria-label="Send voice note"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#9E3E58] hover:bg-[#883249] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="max-w-3xl mx-auto flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handlePhotoUpload(e)}
            />
            <button
              type="button"
              onClick={() => {
                setTrayOpen(false);
                setCameraOpen(true);
              }}
              disabled={sending}
              aria-label="Open camera"
              title="Take a photo"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#FBEFF2] dark:bg-[#312128] hover:bg-[#F3DAE2] dark:hover:bg-[#3F2B34] text-[#9E3E58] dark:text-[#F4B6C7] flex items-center justify-center shrink-0 transition-colors active:scale-95 cursor-pointer"
            >
              <Camera className="w-[18px] h-[18px]" />
            </button>

            <div className="flex-1 min-w-0 h-11 rounded-full bg-[#F8F1F3] dark:bg-[#281E22] border border-transparent focus-within:border-[#D9A3B2] dark:focus-within:border-[#7B4958] pl-4 pr-1.5 flex items-center gap-0.5 transition-colors">
              <input
                type="text"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                placeholder="Message…"
                maxLength={2000}
                className="flex-1 min-w-0 h-full bg-transparent text-[16px] sm:text-[15px] text-[#2B1F23] dark:text-[#F8ECEF] placeholder:text-[#967D85] dark:placeholder:text-[#937B83] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (trayOpen && trayTab === 'gif') {
                    setTrayOpen(false);
                  } else {
                    setTrayTab('gif');
                    setTrayOpen(true);
                  }
                }}
                aria-label="Search GIFs and stickers"
                title="GIFs & Stickers"
                className={`h-7 px-1.5 rounded-lg border text-[10px] font-bold tracking-tight shrink-0 flex items-center justify-center transition-colors cursor-pointer ${
                  trayOpen && (trayTab === 'gif' || trayTab === 'sticker')
                    ? 'border-[#9E3E58] bg-[#9E3E58] text-white'
                    : 'border-[#CBB0B9] dark:border-[#6A4E58] text-[#7E5461] dark:text-[#DEC2CA] hover:bg-[#F1E2E7] dark:hover:bg-[#37282F]'
                }`}
              >
                GIF
              </button>
              <button
                type="button"
                onClick={() => {
                  if (trayOpen && trayTab === 'emoji') {
                    setTrayOpen(false);
                  } else {
                    setTrayTab('emoji');
                    setTrayOpen(true);
                  }
                }}
                aria-label="Open emojis"
                title="Emojis"
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  trayOpen && trayTab === 'emoji'
                    ? 'bg-[#F1DCE3] dark:bg-[#3C2831] text-[#9E3E58] dark:text-[#F4B6C7]'
                    : 'text-[#7E5461] dark:text-[#DEC2CA] hover:bg-[#F1E2E7] dark:hover:bg-[#37282F]'
                }`}
              >
                <Smile className="w-[18px] h-[18px]" />
              </button>
              {!draft.trim() && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  aria-label="Send a photo from gallery"
                  title="Gallery"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#7E5461] dark:text-[#DEC2CA] hover:bg-[#F1E2E7] dark:hover:bg-[#37282F] shrink-0 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>

            {draft.trim() ? (
              <button
                type="submit"
                disabled={sending}
                aria-label="Send message"
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors active:scale-95 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartVoiceRecord()}
                disabled={sending}
                aria-label="Record voice message"
                title="Record voice message"
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors active:scale-95 cursor-pointer"
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>

      <ChatCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onSendPhoto={handleSendCameraPhoto}
        onOpenGallery={() => fileInputRef.current?.click()}
      />

      <ListenTogetherModal
        track={pendingSong}
        partnerName={partnerName}
        partnerAvatar={partnerAvatar}
        onListenTogether={(track) => {
          setPendingSong(null);
          void playTrack(track);
          onOpenMusic();
        }}
        onClose={() => setPendingSong(null)}
      />
    </div>
  );
}

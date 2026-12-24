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
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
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
import { findEmbeddableFallback, getYouTubeIdFromStream, isYouTubeStream } from '../lib/musicApi';
import type {
  MusicPlaylist,
  MusicState,
  MusicTrackEntry,
  SongRef,
} from '../lib/types';
import { useAuth } from './AuthContext';

export type RepeatMode = 'off' | 'all' | 'one';

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    opts: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: () => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;
function loadYouTubeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise<YTGlobal>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

const RECENT_KEY = 'duo_recent_tracks_v2';
function loadRecentTracks(): SongRef[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SongRef[];
    return Array.isArray(parsed)
      ? parsed.filter((t) => isYouTubeStream(t?.streamUrl)).slice(0, 12)
      : [];
  } catch {
    return [];
  }
}
function saveRecentTracks(list: SongRef[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage issues
  }
}

// Split Progress Context: updates smoothly WITHOUT re-rendering Chat/Memories/TrackLists!
interface MusicProgressValue {
  localTime: number;
  audioDuration: number;
}

const MusicProgressContext = createContext<MusicProgressValue>({
  localTime: 0,
  audioDuration: 0,
});

interface MusicContextValue {
  musicState: MusicState | null;
  queue: MusicTrackEntry[];
  favorites: MusicTrackEntry[];
  playlists: MusicPlaylist[];
  recentlyPlayed: SongRef[];
  isBuffering: boolean;
  audioError: string;
  needsUnlock: boolean;
  isYouTubeActive: boolean;
  activeYouTubeId: string | null;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  attachYouTubeHost: (el: HTMLDivElement | null) => void;
  unlockAudio: () => Promise<void>;
  playTrack: (track: SongRef, startSec?: number) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  seekTo: (seconds: number) => Promise<void>;
  skipNext: () => Promise<void>;
  skipPrev: () => Promise<void>;
  resyncNow: () => void;
  addToQueue: (track: SongRef, playNextFlag?: boolean) => Promise<void>;
  removeFromQueue: (itemId: string) => Promise<void>;
  toggleFavorite: (track: SongRef) => Promise<void>;
  isFavorite: (trackId: string) => boolean;
  createPlaylist: (name: string, description: string, coverArt?: string) => Promise<string>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: SongRef) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export function MusicProvider({ children }: { children: ReactNode }) {
  const { accessState, firebaseUser } = useAuth();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytLoadedIdRef = useRef<string>('');
  const ytReadyRef = useRef<boolean>(false);
  const triedFallbackForRef = useRef<Set<string>>(new Set());

  const stateRef = useRef<MusicState | null>(null);
  const queueRef = useRef<MusicTrackEntry[]>([]);
  const favoritesRef = useRef<MusicTrackEntry[]>([]);
  const shuffleRef = useRef<boolean>(false);
  const repeatRef = useRef<RepeatMode>('off');
  const lastProgressEmitRef = useRef<number>(0);

  const [musicState, setMusicState] = useState<MusicState | null>(null);
  const [queue, setQueue] = useState<MusicTrackEntry[]>([]);
  const [favorites, setFavorites] = useState<MusicTrackEntry[]>([]);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<SongRef[]>(loadRecentTracks);
  const [localTime, setLocalTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [isBuffering, setIsBuffering] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [needsUnlock, setNeedsUnlock] = useState(false);

  const [volume, setVolumeState] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('duo_volume'));
      return Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.85;
    } catch {
      return 0.85;
    }
  });
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  stateRef.current = musicState;
  queueRef.current = queue;
  favoritesRef.current = favorites;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;

  const isYouTubeActive = isYouTubeStream(musicState?.streamUrl);
  const activeYouTubeId = getYouTubeIdFromStream(musicState?.streamUrl);

  const pushRecent = useCallback((track: SongRef) => {
    if (!isYouTubeStream(track.streamUrl)) return;
    setRecentlyPlayed((prev) => {
      const next = [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 12);
      saveRecentTracks(next);
      return next;
    });
  }, []);

  const computeExpectedPosition = useCallback((st: MusicState | null): number => {
    if (!st || !st.trackId) return 0;
    const raw = st.isPlaying
      ? st.positionSec + Math.max(0, (Date.now() - st.positionUpdatedAtMs) / 1000)
      : st.positionSec;
    return st.duration > 0 ? Math.min(st.duration, Math.max(0, raw)) : Math.max(0, raw);
  }, []);

  const emitProgress = useCallback((time: number, force = false) => {
    const now = performance.now();
    if (!force && now - lastProgressEmitRef.current < 240) return;
    lastProgressEmitRef.current = now;
    setLocalTime(Math.max(0, time));
  }, []);

  // Auto-advance handler shared between HTML5 audio and YouTube IFrame Player
  const handleTrackFinished = useCallback(() => {
    const uid = firebaseUser?.uid;
    const st = stateRef.current;
    if (!uid || !st) return;

    void (async () => {
      if (repeatRef.current === 'one') {
        await setDoc(doc(db, 'music_state', 'current'), {
          ...st,
          isPlaying: true,
          positionSec: 0,
          positionUpdatedAtMs: Date.now(),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
        return;
      }

      const currentQueue = queueRef.current;
      if (currentQueue.length > 0) {
        const next = currentQueue[0];
        await deleteDoc(doc(db, 'music_queue', next.id)).catch(() => undefined);
        await setDoc(doc(db, 'music_state', 'current'), {
          trackId: next.trackId,
          title: next.title,
          artist: next.artist,
          artwork: next.artwork,
          duration: next.duration,
          streamUrl: next.streamUrl,
          isPlaying: true,
          positionSec: 0,
          positionUpdatedAtMs: Date.now(),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
        return;
      }

      const favs = favoritesRef.current;
      if (repeatRef.current === 'all' && favs.length > 0) {
        const nextIdx = shuffleRef.current
          ? Math.floor(Math.random() * favs.length)
          : (favs.findIndex((f) => f.trackId === st.trackId) + 1) % favs.length;
        const next = favs[nextIdx];
        await setDoc(doc(db, 'music_state', 'current'), {
          trackId: next.trackId,
          title: next.title,
          artist: next.artist,
          artwork: next.artwork,
          duration: next.duration,
          streamUrl: next.streamUrl,
          isPlaying: true,
          positionSec: 0,
          positionUpdatedAtMs: Date.now(),
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    })();
  }, [firebaseUser?.uid]);

  const handleTrackFinishedRef = useRef(handleTrackFinished);
  handleTrackFinishedRef.current = handleTrackFinished;

  // Apply volume & mute to both engines
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
      audioRef.current.muted = muted;
    }
    if (ytReadyRef.current && ytPlayerRef.current) {
      if (muted) ytPlayerRef.current.mute();
      else {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.setVolume(Math.round(volume * 100));
      }
    }
  }, [volume, muted]);

  const syncYouTube = useCallback(
    async (st: MusicState, videoId: string, forceSeek = false) => {
      const host = ytHostRef.current;
      if (!host) return;
      // Always silence HTML5 audio when YouTube mode takes over
      audioRef.current?.pause();

      try {
        const YT = await loadYouTubeApi();
        const targetSec = computeExpectedPosition(st);

        if (!ytPlayerRef.current) {
          ytLoadedIdRef.current = videoId;
          setIsBuffering(true);
          ytPlayerRef.current = new YT.Player(host, {
            width: '100%',
            height: '100%',
            videoId,
            playerVars: {
              autoplay: st.isPlaying ? 1 : 0,
              start: Math.floor(targetSec),
              controls: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
            },
            events: {
              onReady: (e) => {
                ytReadyRef.current = true;
                setIsBuffering(false);
                if (muted) e.target.mute();
                else e.target.setVolume(Math.round(volume * 100));
                const d = e.target.getDuration();
                if (d > 0) setAudioDuration(d);
                if (stateRef.current?.isPlaying) e.target.playVideo();
                else e.target.pauseVideo();
              },
              onStateChange: (e) => {
                if (e.data === YT.PlayerState.BUFFERING) setIsBuffering(true);
                if (e.data === YT.PlayerState.PLAYING) {
                  setIsBuffering(false);
                  setNeedsUnlock(false);
                  setAudioError('');
                  const d = ytPlayerRef.current?.getDuration() || 0;
                  if (d > 0) setAudioDuration(d);
                }
                if (e.data === YT.PlayerState.ENDED) {
                  handleTrackFinishedRef.current();
                }
              },
              onError: () => {
                const stNow = stateRef.current;
                const currentVid = ytLoadedIdRef.current;
                if (
                  stNow &&
                  stNow.title &&
                  currentVid &&
                  !triedFallbackForRef.current.has(stNow.trackId)
                ) {
                  triedFallbackForRef.current.add(stNow.trackId);
                  setIsBuffering(true);
                  setAudioError('Finding a playable official upload…');
                  void findEmbeddableFallback(stNow.title, stNow.artist, currentVid).then((alt) => {
                    const altVid = alt ? getYouTubeIdFromStream(alt.streamUrl) : null;
                    if (altVid && ytReadyRef.current && ytPlayerRef.current) {
                      ytLoadedIdRef.current = altVid;
                      setAudioError('');
                      const startPos = computeExpectedPosition(stateRef.current);
                      if (stateRef.current?.isPlaying) ytPlayerRef.current.loadVideoById(altVid, startPos);
                      else ytPlayerRef.current.cueVideoById(altVid, startPos);
                    } else {
                      setIsBuffering(false);
                      setAudioError('This version blocks embedded playback. Try another upload or open in Spotify.');
                    }
                  });
                  return;
                }
                setIsBuffering(false);
                setAudioError('This version blocks embedded playback. Try another upload or open in Spotify.');
              },
            },
          });
          return;
        }

        if (!ytReadyRef.current) return;

        const player = ytPlayerRef.current;
        if (ytLoadedIdRef.current !== videoId) {
          ytLoadedIdRef.current = videoId;
          setAudioError('');
          setIsBuffering(true);
          if (st.isPlaying) player.loadVideoById(videoId, targetSec);
          else player.cueVideoById(videoId, targetSec);
          return;
        }

        const current = player.getCurrentTime() || 0;
        if (forceSeek || Math.abs(current - targetSec) > 2.5) {
          player.seekTo(targetSec, true);
          emitProgress(targetSec, true);
        }

        if (st.isPlaying) player.playVideo();
        else player.pauseVideo();
      } catch {
        setAudioError('Could not initialize the YouTube player.');
      }
    },
    [computeExpectedPosition, emitProgress, muted, volume]
  );

  const syncPlaybackEngine = useCallback(
    async (st: MusicState | null, forceSeek = false) => {
      const audio = audioRef.current;
      if (!st || !st.trackId || !st.streamUrl) {
        audio?.pause();
        audio?.removeAttribute('src');
        if (ytReadyRef.current && ytPlayerRef.current) ytPlayerRef.current.pauseVideo();
        emitProgress(0, true);
        setAudioDuration(0);
        return;
      }

      pushRecent({
        id: st.trackId,
        title: st.title,
        artist: st.artist,
        artwork: st.artwork,
        duration: st.duration,
        streamUrl: st.streamUrl,
      });

      const ytId = getYouTubeIdFromStream(st.streamUrl);
      if (ytId) {
        await syncYouTube(st, ytId, forceSeek);
        return;
      }

      // Legacy non-YouTube tracks are no longer served in the catalog
      if (ytReadyRef.current && ytPlayerRef.current) {
        ytPlayerRef.current.pauseVideo();
      }
      if (!audio) return;

      const trackChanged = audio.dataset.trackId !== st.trackId;
      if (trackChanged) {
        setAudioError('');
        setIsBuffering(true);
        audio.dataset.trackId = st.trackId;
        audio.src = st.streamUrl;
        audio.load();
      }

      const targetSec = computeExpectedPosition(st);
      const drift = Math.abs((audio.currentTime || 0) - targetSec);
      if (forceSeek || trackChanged || drift > 2.2) {
        try {
          if (audio.readyState >= 1 || Number.isFinite(targetSec)) {
            audio.currentTime = targetSec;
          }
        } catch {
          // Resync after metadata arrives
        }
        emitProgress(targetSec, true);
      }

      if (st.isPlaying) {
        try {
          await audio.play();
          setNeedsUnlock(false);
        } catch {
          setNeedsUnlock(true);
        }
      } else {
        audio.pause();
        setNeedsUnlock(false);
      }
    },
    [computeExpectedPosition, emitProgress, pushRecent, syncYouTube]
  );

  // Create persistent HTML5 <audio> element once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = volume;
    audioRef.current = audio;

    const handleLoadedMetadata = () => {
      setIsBuffering(false);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAudioDuration(audio.duration);
      }
      const st = stateRef.current;
      if (st && st.trackId === audio.dataset.trackId && !isYouTubeStream(st.streamUrl)) {
        const expected = computeExpectedPosition(st);
        if (Math.abs(audio.currentTime - expected) > 1.8) {
          try {
            audio.currentTime = expected;
          } catch {
            // Ignore seek before buffer
          }
        }
      }
    };

    const handleWaiting = () => setIsBuffering(true);
    const handlePlaying = () => {
      setIsBuffering(false);
      setNeedsUnlock(false);
      setAudioError('');
    };
    const handleTimeUpdate = () => {
      if (!isYouTubeStream(stateRef.current?.streamUrl)) {
        emitProgress(audio.currentTime || 0);
      }
    };
    const handleError = () => {
      if (!isYouTubeStream(stateRef.current?.streamUrl)) {
        setIsBuffering(false);
        setAudioError('This stream could not be loaded right now. Try another song.');
      }
    };
    const handleEnded = () => {
      handleTrackFinishedRef.current();
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('error', handleError);
    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [computeExpectedPosition, emitProgress]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lightweight progress tick strictly when a YouTube track is actively playing
  useEffect(() => {
    if (!isYouTubeActive || !musicState?.isPlaying) return;
    const id = window.setInterval(() => {
      if (ytReadyRef.current && ytPlayerRef.current) {
        const cur = ytPlayerRef.current.getCurrentTime?.() ?? 0;
        const dur = ytPlayerRef.current.getDuration?.() ?? 0;
        emitProgress(cur, true);
        if (dur > 0) setAudioDuration(dur);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [isYouTubeActive, musicState?.isPlaying, emitProgress]);

  // Pause local music automatically when a voice message or call starts
  useEffect(() => {
    const handleLocalPause = () => {
      audioRef.current?.pause();
      if (ytReadyRef.current && ytPlayerRef.current) {
        ytPlayerRef.current.pauseVideo();
      }
    };
    window.addEventListener('duo-local-pause-music', handleLocalPause);
    return () => window.removeEventListener('duo-local-pause-music', handleLocalPause);
  }, []);

  const attachYouTubeHost = useCallback(
    (el: HTMLDivElement | null) => {
      ytHostRef.current = el;
      if (el && stateRef.current && isYouTubeStream(stateRef.current.streamUrl)) {
        const ytId = getYouTubeIdFromStream(stateRef.current.streamUrl);
        if (ytId) void syncYouTube(stateRef.current, ytId, false);
      }
    },
    [syncYouTube]
  );

  // Real-time Firestore listeners
  useEffect(() => {
    if (accessState !== 'authorized' || !firebaseUser) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'music_state', 'current'),
        (snap) => {
          if (snap.exists()) {
            const st = snap.data() as MusicState;
            setMusicState(st);
            void syncPlaybackEngine(st);
          } else {
            setMusicState(null);
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, 'music_state/current');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'music_queue'), orderBy('order', 'asc'), limit(100)),
        (snap) => {
          setQueue(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicTrackEntry, 'id'>) })));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'music_queue');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'music_favorites'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => {
          setFavorites(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicTrackEntry, 'id'>) })));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'music_favorites');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'music_playlists'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setPlaylists(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicPlaylist, 'id'>) })));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'music_playlists');
        }
      )
    );

    const handleResync = () => {
      if (stateRef.current) void syncPlaybackEngine(stateRef.current, true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleResync();
    };
    window.addEventListener('online', handleResync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('online', handleResync);
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubs.forEach((u) => u());
    };
  }, [accessState, firebaseUser, syncPlaybackEngine]);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    setMuted(clamped === 0);
    try {
      localStorage.setItem('duo_volume', String(clamped));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  const unlockAudio = useCallback(async () => {
    if (stateRef.current) await syncPlaybackEngine(stateRef.current, true);
  }, [syncPlaybackEngine]);

  const playTrack = useCallback(
    async (track: SongRef, startSec = 0) => {
      if (!firebaseUser) return;
      setAudioError('');
      try {
        await setDoc(doc(db, 'music_state', 'current'), {
          trackId: sanitizeId(track.id),
          title: track.title.slice(0, 200),
          artist: track.artist.slice(0, 160),
          artwork: track.artwork.slice(0, 600),
          duration: Math.max(0, Math.min(14400, Math.round(track.duration))),
          streamUrl: track.streamUrl.slice(0, 600),
          isPlaying: true,
          positionSec: Math.max(0, startSec),
          positionUpdatedAtMs: Date.now(),
          updatedBy: firebaseUser.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'music_state/current');
      }
    },
    [firebaseUser]
  );

  const togglePlayPause = useCallback(async () => {
    if (!firebaseUser || !stateRef.current || !stateRef.current.trackId) return;
    const st = stateRef.current;
    const currentPos = isYouTubeStream(st.streamUrl)
      ? ytPlayerRef.current?.getCurrentTime?.() ?? computeExpectedPosition(st)
      : audioRef.current?.currentTime ?? computeExpectedPosition(st);
    const nextPlaying = !st.isPlaying;
    try {
      await setDoc(doc(db, 'music_state', 'current'), {
        trackId: st.trackId,
        title: st.title,
        artist: st.artist,
        artwork: st.artwork,
        duration: st.duration,
        streamUrl: st.streamUrl,
        isPlaying: nextPlaying,
        positionSec: Math.max(0, Math.min(14400, currentPos)),
        positionUpdatedAtMs: Date.now(),
        updatedBy: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'music_state/current');
    }
  }, [firebaseUser, computeExpectedPosition]);

  const seekTo = useCallback(
    async (seconds: number) => {
      if (!firebaseUser || !stateRef.current || !stateRef.current.trackId) return;
      const st = stateRef.current;
      const maxDur = audioDuration || st.duration || 14400;
      const clamped = Math.max(0, Math.min(maxDur, seconds));
      if (isYouTubeStream(st.streamUrl)) {
        ytPlayerRef.current?.seekTo(clamped, true);
      } else if (audioRef.current) {
        audioRef.current.currentTime = clamped;
      }
      emitProgress(clamped, true);
      try {
        await setDoc(doc(db, 'music_state', 'current'), {
          trackId: st.trackId,
          title: st.title,
          artist: st.artist,
          artwork: st.artwork,
          duration: Math.max(0, Math.round(st.duration || audioDuration || 0)),
          streamUrl: st.streamUrl,
          isPlaying: st.isPlaying,
          positionSec: clamped,
          positionUpdatedAtMs: Date.now(),
          updatedBy: firebaseUser.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'music_state/current');
      }
    },
    [firebaseUser, audioDuration, emitProgress]
  );

  const skipNext = useCallback(async () => {
    if (!firebaseUser) return;
    if (queueRef.current.length > 0) {
      const next = queueRef.current[0];
      await deleteDoc(doc(db, 'music_queue', next.id)).catch(() => undefined);
      await playTrack({
        id: next.trackId,
        title: next.title,
        artist: next.artist,
        artwork: next.artwork,
        duration: next.duration,
        streamUrl: next.streamUrl,
      });
    } else if (favoritesRef.current.length > 0) {
      const favs = favoritesRef.current;
      const idx = shuffleRef.current
        ? Math.floor(Math.random() * favs.length)
        : (favs.findIndex((f) => f.trackId === stateRef.current?.trackId) + 1) % favs.length;
      const next = favs[idx];
      await playTrack({
        id: next.trackId,
        title: next.title,
        artist: next.artist,
        artwork: next.artwork,
        duration: next.duration,
        streamUrl: next.streamUrl,
      });
    }
  }, [firebaseUser, playTrack]);

  const skipPrev = useCallback(async () => {
    const currentPos = isYouTubeStream(stateRef.current?.streamUrl)
      ? ytPlayerRef.current?.getCurrentTime?.() ?? 0
      : audioRef.current?.currentTime ?? 0;
    if (currentPos > 4) {
      await seekTo(0);
      return;
    }
    const favs = favoritesRef.current;
    if (favs.length > 0) {
      const idx = favs.findIndex((f) => f.trackId === stateRef.current?.trackId);
      const prev = favs[(idx - 1 + favs.length) % favs.length];
      await playTrack({
        id: prev.trackId,
        title: prev.title,
        artist: prev.artist,
        artwork: prev.artwork,
        duration: prev.duration,
        streamUrl: prev.streamUrl,
      });
    } else {
      await seekTo(0);
    }
  }, [seekTo, playTrack]);

  const resyncNow = useCallback(() => {
    if (stateRef.current) void syncPlaybackEngine(stateRef.current, true);
  }, [syncPlaybackEngine]);

  const addToQueue = useCallback(
    async (track: SongRef, playNextFlag = false) => {
      if (!firebaseUser) return;
      const itemId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const minOrder = queueRef.current.length > 0 ? Math.min(...queueRef.current.map((q) => q.order ?? Date.now())) : Date.now();
      const orderVal = playNextFlag ? Math.max(0, minOrder - 10) : Date.now();
      try {
        await setDoc(doc(db, 'music_queue', itemId), {
          trackId: sanitizeId(track.id),
          title: track.title.slice(0, 200),
          artist: track.artist.slice(0, 160),
          artwork: track.artwork.slice(0, 600),
          duration: Math.max(0, Math.min(14400, Math.round(track.duration))),
          streamUrl: track.streamUrl.slice(0, 600),
          addedBy: firebaseUser.uid,
          order: orderVal,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `music_queue/${itemId}`);
      }
    },
    [firebaseUser]
  );

  const removeFromQueue = useCallback(async (itemId: string) => {
    try {
      await deleteDoc(doc(db, 'music_queue', itemId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `music_queue/${itemId}`);
    }
  }, []);

  const isFavorite = useCallback(
    (trackId: string) => favorites.some((f) => f.trackId === sanitizeId(trackId)),
    [favorites]
  );

  const toggleFavorite = useCallback(
    async (track: SongRef) => {
      if (!firebaseUser) return;
      const id = sanitizeId(track.id);
      const ref = doc(db, 'music_favorites', id);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await deleteDoc(ref);
        } else {
          await setDoc(ref, {
            trackId: id,
            title: track.title.slice(0, 200),
            artist: track.artist.slice(0, 160),
            artwork: track.artwork.slice(0, 600),
            duration: Math.max(0, Math.min(14400, Math.round(track.duration))),
            streamUrl: track.streamUrl.slice(0, 600),
            addedBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `music_favorites/${id}`);
      }
    },
    [firebaseUser]
  );

  const createPlaylist = useCallback(
    async (name: string, description: string, coverArt = ''): Promise<string> => {
      if (!firebaseUser) return '';
      const id = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      try {
        await setDoc(doc(db, 'music_playlists', id), {
          name: name.trim().slice(0, 80) || 'Our Playlist',
          description: description.trim().slice(0, 240),
          coverArt: coverArt.slice(0, 600),
          createdBy: firebaseUser.uid,
          trackCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `music_playlists/${id}`);
      }
    },
    [firebaseUser]
  );

  const deletePlaylist = useCallback(async (playlistId: string) => {
    try {
      await deleteDoc(doc(db, 'music_playlists', playlistId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `music_playlists/${playlistId}`);
    }
  }, []);

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: SongRef) => {
      if (!firebaseUser) return;
      const trackId = sanitizeId(track.id);
      const trackRef = doc(db, 'music_playlists', playlistId, 'tracks', trackId);
      const playlistRef = doc(db, 'music_playlists', playlistId);
      try {
        const existing = await getDoc(trackRef);
        if (existing.exists()) return;
        await setDoc(trackRef, {
          trackId,
          title: track.title.slice(0, 200),
          artist: track.artist.slice(0, 160),
          artwork: track.artwork.slice(0, 600),
          duration: Math.max(0, Math.min(14400, Math.round(track.duration))),
          streamUrl: track.streamUrl.slice(0, 600),
          addedBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        const plSnap = await getDoc(playlistRef);
        if (plSnap.exists()) {
          await updateDoc(playlistRef, {
            coverArt: plSnap.data()?.coverArt || track.artwork.slice(0, 600),
            trackCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `music_playlists/${playlistId}/tracks/${trackId}`);
      }
    },
    [firebaseUser]
  );

  const removeTrackFromPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    const trackRef = doc(db, 'music_playlists', playlistId, 'tracks', trackId);
    const playlistRef = doc(db, 'music_playlists', playlistId);
    try {
      await deleteDoc(trackRef);
      const plSnap = await getDoc(playlistRef);
      if (plSnap.exists() && (plSnap.data()?.trackCount ?? 0) > 0) {
        await updateDoc(playlistRef, {
          trackCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `music_playlists/${playlistId}/tracks/${trackId}`);
    }
  }, []);

  const progressValue = useMemo<MusicProgressValue>(
    () => ({ localTime, audioDuration }),
    [localTime, audioDuration]
  );

  const value = useMemo<MusicContextValue>(
    () => ({
      musicState,
      queue,
      favorites,
      playlists,
      recentlyPlayed,
      isBuffering,
      audioError,
      needsUnlock,
      isYouTubeActive,
      activeYouTubeId,
      volume,
      muted,
      shuffle,
      repeatMode,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      attachYouTubeHost,
      unlockAudio,
      playTrack,
      togglePlayPause,
      seekTo,
      skipNext,
      skipPrev,
      resyncNow,
      addToQueue,
      removeFromQueue,
      toggleFavorite,
      isFavorite,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
    }),
    [
      musicState,
      queue,
      favorites,
      playlists,
      recentlyPlayed,
      isBuffering,
      audioError,
      needsUnlock,
      isYouTubeActive,
      activeYouTubeId,
      volume,
      muted,
      shuffle,
      repeatMode,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      attachYouTubeHost,
      unlockAudio,
      playTrack,
      togglePlayPause,
      seekTo,
      skipNext,
      skipPrev,
      resyncNow,
      addToQueue,
      removeFromQueue,
      toggleFavorite,
      isFavorite,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
    ]
  );

  return (
    <MusicContext.Provider value={value}>
      <MusicProgressContext.Provider value={progressValue}>
        {children}
      </MusicProgressContext.Provider>
    </MusicContext.Provider>
  );
}

export function useMusic(): MusicContextValue {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used within MusicProvider');
  return ctx;
}

export function useMusicProgress(): MusicProgressValue {
  return useContext(MusicProgressContext);
}

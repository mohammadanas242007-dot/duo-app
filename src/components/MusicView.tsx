import { memo, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ExternalLink,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Send,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useMusic, useMusicProgress } from '../context/MusicContext';
import { db, DUO_ASSETS, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatDuration } from '../lib/imageUtils';
import {
  ARTIST_CHIPS,
  getSpotifySearchUrl,
  getYouTubeMusicSearchUrl,
  MOOD_SHELVES,
  resolveYouTubeTrack,
  searchFullTracks,
} from '../lib/musicApi';
import type { MusicPlaylist, MusicTrackEntry, SongRef } from '../lib/types';
import { SafeImage } from './DuoIcons';
import { ListenTogetherModal } from './ListenTogetherModal';

type MusicTab = 'discover' | 'queue' | 'favorites' | 'playlists';

// Isolated progress scrubber so timeupdate never re-renders the track lists or player card
function PlayerScrubber({
  fallbackDuration,
  disabled,
  onSeek,
}: {
  fallbackDuration: number;
  disabled: boolean;
  onSeek: (sec: number) => void;
}) {
  const { localTime, audioDuration } = useMusicProgress();
  const total = audioDuration || fallbackDuration || 0;
  const clamped = Math.min(localTime, total || 0);
  const pct = total > 0 ? Math.min(100, (clamped / total) * 100) : 0;

  return (
    <div>
      <div className="relative flex items-center h-5">
        <div className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-[#EAD3DA] dark:bg-[#3A2930] overflow-hidden">
          <div
            className="h-full bg-[#9E3E58] dark:bg-[#F4B6C7] origin-left will-change-transform"
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={total || 100}
          step={1}
          value={clamped}
          disabled={disabled}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek track position"
          className="duo-range relative z-10 w-full h-5"
        />
      </div>
      <div className="mt-0.5 flex items-center justify-between text-[11px] tabular-nums text-[#7E666D] dark:text-[#C0AAB1]">
        <span>{formatDuration(clamped)}</span>
        <span>{total > 0 ? formatDuration(total) : 'Live'}</span>
      </div>
    </div>
  );
}

const TrackRow = memo(function TrackRow({
  track,
  active,
  fav,
  onPlay,
  onToggleFav,
  onAddPlaylist,
  onQueue,
  extraAction,
}: {
  track: SongRef;
  active: boolean;
  fav: boolean;
  onPlay: () => void;
  onToggleFav: () => void;
  onAddPlaylist: () => void;
  onQueue: () => void;
  extraAction?: { label: string; onClick: () => void };
}) {
  return (
    <div
      className={`duo-cv-row flex items-center gap-3 p-2.5 rounded-2xl transition-colors ${
        active
          ? 'bg-[#FCEEF2] dark:bg-[#312128]'
          : 'hover:bg-[#FAF3F5] dark:hover:bg-[#251C20]'
      }`}
    >
      <button
        type="button"
        onClick={onPlay}
        className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 cursor-pointer group"
        aria-label={`Play ${track.title}`}
      >
        <SafeImage src={track.artwork} alt={track.title} className="w-full h-full object-cover" />
        <div
          className={`absolute inset-0 bg-black/35 flex items-center justify-center transition-opacity ${
            active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <Play className="w-4 h-4 text-white fill-current ml-0.5" />
        </div>
      </button>

      <button type="button" onClick={onPlay} className="min-w-0 flex-1 text-left cursor-pointer">
        <p className={`text-sm font-semibold truncate ${active ? 'text-[#8F354E] dark:text-[#F4B6C7]' : ''}`}>
          {track.title}
        </p>
        <p className="text-xs text-[#786269] dark:text-[#B9A3AA] truncate tabular-nums">
          {track.artist}
          {track.duration > 0 ? ` · ${formatDuration(track.duration)}` : track.streamUrl.startsWith('youtube:') ? ' · YouTube' : ''}
        </p>
      </button>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onToggleFav}
          aria-label={fav ? 'Remove from favorites' : 'Save to favorites'}
          className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
            fav ? 'text-[#B44D69] dark:text-[#F0AEC0]' : 'text-[#8A7179] dark:text-[#A9929A] hover:text-[#9E3E58]'
          }`}
        >
          <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onAddPlaylist}
          aria-label="Add to playlist"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#8A7179] dark:text-[#A9929A] hover:text-[#9E3E58] cursor-pointer"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        {extraAction ? (
          <button
            type="button"
            onClick={extraAction.onClick}
            aria-label={extraAction.label}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#8A7179] dark:text-[#A9929A] hover:text-[#A12E48] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onQueue}
            aria-label="Add to queue"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#8A7179] dark:text-[#A9929A] hover:text-[#9E3E58] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
});

export function MusicView({ onSharedToChat }: { onSharedToChat?: () => void }) {
  const { firebaseUser, partner, role, room } = useAuth();
  const {
    musicState,
    queue,
    favorites,
    playlists,
    recentlyPlayed,
    isBuffering,
    audioError,
    needsUnlock,
    isYouTubeActive,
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
  } = useMusic();

  const [tab, setTab] = useState<MusicTab>('discover');
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<SongRef[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [activeQueryLabel, setActiveQueryLabel] = useState('Popular original hits');
  const [toast, setToast] = useState('');
  const [stageView, setStageView] = useState<'cover' | 'vinyl' | 'video'>('cover');

  // YouTube full-length link sync box
  const [ytDrawerOpen, setYtDrawerOpen] = useState(false);
  const [ytInput, setYtInput] = useState('');
  const [ytBusy, setYtBusy] = useState(false);
  const [ytError, setYtError] = useState('');

  // Playlist state
  const [selectedPlaylist, setSelectedPlaylist] = useState<MusicPlaylist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<MusicTrackEntry[]>([]);
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [pickerTrack, setPickerTrack] = useState<SongRef | null>(null);
  const [pendingTrack, setPendingTrack] = useState<SongRef | null>(null);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    attachYouTubeHost(ytMountRef.current);
  }, [attachYouTubeHost]);

  const rawRoomPartnerName =
    room?.partnerName && room.partnerName.toLowerCase() !== 'my love'
      ? room.partnerName
      : 'My Favorite Person';
  const partnerName =
    partner?.displayName || (role === 'owner' ? rawRoomPartnerName : room?.ownerName || 'Anas');
  const partnerAvatar =
    partner?.photoUrl || (role === 'owner' ? DUO_ASSETS.avatarPartner : DUO_ASSETS.avatarAnas);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2000);
  };

  // Debounced live search with AbortController (zero stale overwrites or lag)
  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = window.setTimeout(() => {
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setSearching(true);
      setSearchError('');
      setActiveQueryLabel(trimmed ? `Original songs for "${trimmed}"` : 'Popular original hits');
      void searchFullTracks(trimmed, ctrl.signal)
        .then((rows) => {
          if (ctrl.signal.aborted) return;
          setSearchResults(rows);
          if (rows.length === 0) {
            setSearchError('No matching original song found. Try the exact artist + song name, or paste a YouTube song link.');
          }
        })
        .catch((err) => {
          if (ctrl.signal.aborted) return;
          setSearchError(err instanceof Error ? err.message : 'Search failed.');
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setSearching(false);
        });
    }, trimmed ? 360 : 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchInput]);

  // Real-time selected playlist tracks
  useEffect(() => {
    if (!selectedPlaylist) {
      setPlaylistTracks([]);
      return;
    }
    const q = query(
      collection(db, 'music_playlists', selectedPlaylist.id, 'tracks'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPlaylistTracks(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MusicTrackEntry, 'id'>) }))
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `music_playlists/${selectedPlaylist.id}/tracks`);
      }
    );
    return unsub;
  }, [selectedPlaylist]);

  const handlePlayYouTubeLink = async (e: FormEvent, addToQueueOnly = false) => {
    e.preventDefault();
    if (!ytInput.trim()) return;
    setYtBusy(true);
    setYtError('');
    try {
      const track = await resolveYouTubeTrack(ytInput);
      if (addToQueueOnly) {
        await addToQueue(track);
        showToast('Added YouTube song to queue');
      } else {
        await playTrack(track);
        showToast('Synced YouTube song playing');
      }
      setYtInput('');
      setYtDrawerOpen(false);
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'Could not load that link.');
    } finally {
      setYtBusy(false);
    }
  };

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    await createPlaylist(newPlName, newPlDesc);
    setNewPlName('');
    setNewPlDesc('');
    setShowCreatePlaylist(false);
    showToast('Playlist created');
  };

  const handleShareCurrentToChat = async () => {
    if (!firebaseUser || !musicState?.trackId) return;
    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await setDoc(doc(db, 'messages', id), {
        senderId: firebaseUser.uid,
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
        reactions: {},
        readBy: [firebaseUser.uid],
        createdAt: serverTimestamp(),
      });
      showToast('Shared to chat');
      onSharedToChat?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `messages/${id}`);
    }
  };

  const currentIsPlaying = Boolean(musicState?.isPlaying && !needsUnlock);
  const currentTrackAsRef: SongRef | null = musicState?.trackId
    ? {
        id: musicState.trackId,
        title: musicState.title,
        artist: musicState.artist,
        artwork: musicState.artwork,
        duration: musicState.duration,
        streamUrl: musicState.streamUrl,
      }
    : null;

  const renderTrack = (track: SongRef, extraAction?: { label: string; onClick: () => void }) => (
    <TrackRow
      key={`${track.id}_${extraAction?.label || 'row'}`}
      track={track}
      active={musicState?.trackId === track.id}
      fav={isFavorite(track.id)}
      onPlay={() => setPendingTrack(track)}
      onToggleFav={() => {
        const wasFav = isFavorite(track.id);
        void toggleFavorite(track);
        showToast(wasFav ? 'Removed from favorites' : 'Saved to favorites');
      }}
      onAddPlaylist={() => setPickerTrack(track)}
      onQueue={() => {
        void addToQueue(track);
        showToast('Added to shared queue');
      }}
      extraAction={extraAction}
    />
  );

  return (
    <div className="relative h-full overflow-y-auto overflow-x-hidden duo-scroll px-3.5 sm:px-8 pt-[max(1.25rem,env(safe-area-inset-top))] lg:pt-6 pb-6">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-7 pb-10 items-start">
        {/* Left / Top: Spotify-Grade Ambient Player Stage */}
        <section className="relative lg:col-span-5 lg:sticky lg:top-6 rounded-3xl overflow-hidden bg-gradient-to-b from-white via-[#FFF7F9] to-[#FBEFF2] dark:from-[#241A1E] dark:via-[#1D1519] dark:to-[#181114] border border-[#F0DCE2] dark:border-[#38292F] p-5 sm:p-7 shadow-[0_24px_60px_-32px_rgba(143,53,78,0.34)]">
          {/* Subtle ambient album-art glow behind the player */}
          <div className="pointer-events-none absolute -inset-10 opacity-[0.16] dark:opacity-[0.22] blur-3xl">
            <SafeImage
              src={musicState?.artwork || DUO_ASSETS.musicDefault}
              alt=""
              className="w-full h-full object-cover"
            />
          </div>

          <div className="relative z-10">
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <SafeImage
                  src={partnerAvatar}
                  alt={partnerName}
                  className="w-8 h-8 rounded-full object-cover ring-2 ring-[#F2D5DF] dark:ring-[#4A323B]"
                />
                <p className="text-xs text-[#6E565E] dark:text-[#C5AEB5] truncate">
                  {partner?.online ? `Listening with ${partnerName}` : `Synced for you & ${partnerName}`}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <div className="flex items-center p-0.5 rounded-full bg-white/75 dark:bg-[#2F2127]/80">
                  {(['cover', 'vinyl', ...(isYouTubeActive ? (['video'] as const) : [])] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setStageView(mode)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                        stageView === mode
                          ? 'bg-[#9E3E58] text-white'
                          : 'text-[#7E5461] dark:text-[#E2C6CF]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={resyncNow}
                  title="Resynchronize playback"
                  aria-label="Resynchronize playback"
                  className="w-9 h-9 rounded-full hover:bg-white/80 dark:hover:bg-[#312329] text-[#7E5461] dark:text-[#DEC2CA] flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Persistent YouTube Stage (plays silently offscreen in Cover/Vinyl modes just like Spotify!) */}
            <div
              className={
                isYouTubeActive && stageView === 'video'
                  ? 'mt-5 w-full aspect-video rounded-2xl overflow-hidden bg-black shadow-lg'
                  : 'fixed -left-[9999px] top-0 w-[320px] h-[200px] opacity-0 pointer-events-none overflow-hidden'
              }
            >
              <div ref={ytMountRef} className="w-full h-full" />
            </div>

            {/* Spotify-Style Album Artwork / Spinning Vinyl */}
            {(!isYouTubeActive || stageView !== 'video') && (
              <div className="mt-6 flex justify-center">
                {stageView === 'vinyl' ? (
                  <div className="relative w-56 h-56 sm:w-64 sm:h-64 rounded-full p-2.5 bg-gradient-to-br from-[#F6DFE6] via-[#FFFBF8] to-[#EBC6D1] dark:from-[#3B262E] dark:via-[#23191D] dark:to-[#2F1E25] shadow-[0_24px_50px_-18px_rgba(143,53,78,0.42)]">
                    <div
                      className={`w-full h-full rounded-full overflow-hidden ${
                        currentIsPlaying ? 'animate-duo-vinyl' : 'animate-duo-vinyl-paused'
                      }`}
                    >
                      <SafeImage
                        src={musicState?.artwork || DUO_ASSETS.musicDefault}
                        alt={musicState?.title || 'DUO Music Room'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="pointer-events-none absolute inset-0 m-auto w-9 h-9 rounded-full bg-[#FFFBF8] dark:bg-[#1C1417] ring-4 ring-[#EAD2D9]/80 dark:ring-[#3A282F]" />
                  </div>
                ) : (
                  <div
                    className={`w-56 h-56 sm:w-64 sm:h-64 rounded-3xl overflow-hidden shadow-[0_24px_54px_-18px_rgba(143,53,78,0.45)] transition-transform duration-500 ${
                      currentIsPlaying ? 'scale-100' : 'scale-[0.94]'
                    }`}
                  >
                    <SafeImage
                      src={musicState?.artwork || DUO_ASSETS.musicDefault}
                      alt={musicState?.title || 'DUO Music Room'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Track Title & Artist */}
            <div className="mt-6 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-3xl font-semibold leading-tight text-[#2B1F23] dark:text-[#F8ECEF] truncate">
                  {musicState?.title || 'Pick any song'}
                </h2>
                <p className="mt-0.5 text-sm text-[#786269] dark:text-[#C2ACB3] truncate">
                  {musicState?.artist || 'Search below or paste any YouTube song link'}
                </p>
              </div>
              <button
                type="button"
                disabled={!currentTrackAsRef}
                onClick={() => currentTrackAsRef && void toggleFavorite(currentTrackAsRef)}
                aria-label="Favorite current song"
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                  currentTrackAsRef && isFavorite(currentTrackAsRef.id)
                    ? 'text-[#B44D69] dark:text-[#F0AEC0] bg-white/80 dark:bg-[#322228]'
                    : 'text-[#6D4753] dark:text-[#D5BAC2] hover:bg-white/60 dark:hover:bg-[#312329]'
                }`}
              >
                <Heart className={`w-5 h-5 ${currentTrackAsRef && isFavorite(currentTrackAsRef.id) ? 'fill-current' : ''}`} />
              </button>
            </div>

            {(audioError || isBuffering) && (
              <p className="mt-2 text-xs text-[#9E3E58] dark:text-[#F3B0C2]">
                {audioError || 'Buffering full song…'}
              </p>
            )}
            {needsUnlock && musicState?.isPlaying && (
              <button
                type="button"
                onClick={() => void unlockAudio()}
                className="mt-3 rounded-full bg-[#9E3E58] text-white px-4 py-1.5 text-xs font-medium cursor-pointer"
              >
                Tap to enable synced sound
              </button>
            )}

            {/* Isolated Progress Scrubber */}
            <div className="mt-5">
              <PlayerScrubber
                fallbackDuration={musicState?.duration || 0}
                disabled={!musicState?.trackId}
                onSeek={(sec) => void seekTo(sec)}
              />
            </div>

            {/* Spotify-Style Transport Controls */}
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  shuffle
                    ? 'text-[#9E3E58] dark:text-[#F4B6C7] bg-white/70 dark:bg-[#33232A]'
                    : 'text-[#7E666D] dark:text-[#B59DA5] hover:bg-white/50 dark:hover:bg-[#2F2127]'
                }`}
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void skipPrev()}
                aria-label="Previous song"
                className="w-11 h-11 rounded-full flex items-center justify-center text-[#5D3844] dark:text-[#E7CED6] hover:bg-white/60 dark:hover:bg-[#312329] cursor-pointer"
              >
                <SkipBack className="w-5 h-5" />
              </button>

              <button
                type="button"
                disabled={!musicState?.trackId}
                onClick={() => void (needsUnlock ? unlockAudio() : togglePlayPause())}
                aria-label={currentIsPlaying ? 'Pause' : 'Play'}
                className="w-16 h-16 rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-45 text-white flex items-center justify-center shadow-[0_14px_30px_-12px_rgba(158,62,88,0.62)] active:scale-95 transition-transform cursor-pointer"
              >
                {currentIsPlaying ? (
                  <Pause className="w-6 h-6 fill-current" />
                ) : (
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void skipNext()}
                aria-label="Next song"
                className="w-11 h-11 rounded-full flex items-center justify-center text-[#5D3844] dark:text-[#E7CED6] hover:bg-white/60 dark:hover:bg-[#312329] cursor-pointer"
              >
                <SkipForward className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  repeatMode !== 'off'
                    ? 'text-[#9E3E58] dark:text-[#F4B6C7] bg-white/70 dark:bg-[#33232A]'
                    : 'text-[#7E666D] dark:text-[#B59DA5] hover:bg-white/50 dark:hover:bg-[#2F2127]'
                }`}
              >
                {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
            </div>

            {/* Bottom Utility Row: Volume & Share to Chat */}
            <div className="mt-5 flex items-center justify-between gap-4 pt-3 border-t border-[#EEDCE2]/80 dark:border-[#36262C]">
              <div className="flex items-center gap-2 flex-1 max-w-[160px]">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="text-[#6D4753] dark:text-[#D5BAC2] cursor-pointer"
                >
                  {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  aria-label="Volume"
                  className="duo-range w-full h-4 bg-[#EBD4DC] dark:bg-[#3A2930] rounded-full"
                />
              </div>

              <button
                type="button"
                disabled={!musicState?.trackId}
                onClick={() => void handleShareCurrentToChat()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8F354E] dark:text-[#F2BAC9] hover:opacity-80 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send to chat
              </button>
            </div>

            {toast && (
              <p className="mt-3 text-center text-xs font-medium text-[#8F354E] dark:text-[#F4B6C7]">
                {toast}
              </p>
            )}
          </div>
        </section>

        {/* Right / Bottom: Spotify-Style Discover, Mood Shelves, Queue, Favorites & Playlists */}
        <section className="lg:col-span-7 space-y-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-4xl font-semibold text-[#2B1F23] dark:text-[#F8ECEF]">
                Music Room
              </h1>
              <p className="text-xs text-[#786269] dark:text-[#BCA5AC] mt-0.5">
                Original songs by your favorite artists, synced live for two
              </p>
            </div>
            <button
              type="button"
              onClick={() => setYtDrawerOpen((o) => !o)}
              className="min-h-[38px] inline-flex items-center gap-2 rounded-full border border-[#EBCAD4] dark:border-[#49323B] bg-white dark:bg-[#241B1F] hover:bg-[#FBEFF2] dark:hover:bg-[#312228] text-[#8F354E] dark:text-[#F2BAC9] px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              Paste song link
            </button>
          </div>

          {/* Synced YouTube Song Link Drawer (Unlocks almost every mainstream song in full length!) */}
          {ytDrawerOpen && (
            <form
              onSubmit={(e) => void handlePlayYouTubeLink(e, false)}
              className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#EBCAD4] dark:border-[#49323B] p-5 space-y-3 shadow-sm animate-duo-fade-in"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-xl font-semibold">Play Any Mainstream Song Together</h3>
                  <p className="text-xs text-[#786269] dark:text-[#BCA5AC] mt-0.5">
                    Copy any song link from YouTube or YouTube Music and paste it here for full-length synced playback across both devices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setYtDrawerOpen(false)}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FBEFF2] dark:hover:bg-[#2F2127] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                placeholder="https://music.youtube.com/watch?v=... or https://youtu.be/..."
                className="w-full h-11 rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-sm focus:outline-none focus:border-[#B44D69]"
              />
              {ytError && <p className="text-xs text-[#9E2A3F] dark:text-[#F49EB0]">{ytError}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={ytBusy || !ytInput.trim()}
                  className="min-h-[40px] rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-50 text-white px-5 text-xs font-semibold cursor-pointer"
                >
                  {ytBusy ? 'Loading…' : 'Play together now'}
                </button>
                <button
                  type="button"
                  disabled={ytBusy || !ytInput.trim()}
                  onClick={(e) => void handlePlayYouTubeLink(e, true)}
                  className="min-h-[40px] rounded-full bg-[#FBEFF2] dark:bg-[#312228] text-[#8F354E] dark:text-[#F2BAC9] px-5 text-xs font-semibold cursor-pointer"
                >
                  Add to queue
                </button>
                <a
                  href={getYouTubeMusicSearchUrl(searchInput)}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-xs font-medium text-[#6E565E] dark:text-[#C5AEB5] hover:bg-[#FAF3F5] dark:hover:bg-[#2A2024]"
                >
                  Find song on YouTube Music
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </form>
          )}

          {/* Segmented Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#F6EBEE] dark:bg-[#241B1F] overflow-x-auto duo-scroll">
            {([
              { id: 'discover', label: 'Discover' },
              { id: 'queue', label: `Queue (${queue.length})` },
              { id: 'favorites', label: `Favorites (${favorites.length})` },
              { id: 'playlists', label: `Playlists (${playlists.length})` },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setSelectedPlaylist(null);
                }}
                className={`flex-1 min-w-fit min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  tab === item.id
                    ? 'bg-white dark:bg-[#35262C] text-[#8F354E] dark:text-[#F5C5D2] shadow-xs'
                    : 'text-[#786269] dark:text-[#BBA4AC] hover:text-[#2B1F23] dark:hover:text-[#F8ECEF]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'discover' && (
            <div className="space-y-5">
              {/* Instant Live Search */}
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8C7179] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search any artist or original song (e.g. Arijit Singh, The Weeknd)…"
                    className="w-full h-12 rounded-full bg-white dark:bg-[#20191C] border border-[#EEDCE2] dark:border-[#38292F] pl-11 pr-10 text-sm focus:outline-none focus:border-[#B44D69] shadow-xs"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[#8C7179] hover:bg-[#FBEFF2] dark:hover:bg-[#312228] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Quick Original Artist Chips */}
                <div className="flex gap-2 overflow-x-auto duo-scroll pb-1">
                  {ARTIST_CHIPS.map((artist) => {
                    const active = searchInput.trim().toLowerCase() === artist.toLowerCase();
                    return (
                      <button
                        key={artist}
                        type="button"
                        onClick={() => setSearchInput(active ? '' : artist)}
                        className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#9E3E58] text-white'
                            : 'bg-white dark:bg-[#241B1F] border border-[#EEDCE2] dark:border-[#38292F] text-[#5F4950] dark:text-[#D5C0C7] hover:bg-[#FBEFF2] dark:hover:bg-[#312228]'
                        }`}
                      >
                        {artist}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Spotify-Style Artist & Vibe Shelf Cards */}
              {!searchInput.trim() && (
                <div>
                  <h3 className="font-display text-xl font-semibold mb-2.5 px-1">Popular Artists & Vibes</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {MOOD_SHELVES.map((mood) => (
                      <button
                        key={mood.query}
                        type="button"
                        onClick={() => setSearchInput(mood.query)}
                        style={{ background: mood.gradient }}
                        className="rounded-2xl p-4 text-left text-white shadow-sm hover:scale-[1.015] active:scale-[0.985] transition-transform cursor-pointer min-h-[84px] flex flex-col justify-between"
                      >
                        <span className="font-display text-xl font-semibold leading-tight">
                          {mood.title}
                        </span>
                        <span className="text-[11px] text-white/85 leading-snug mt-1">
                          {mood.subtitle}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Recently Played Strip */}
              {!searchInput.trim() && recentlyPlayed.length > 0 && (
                <div>
                  <h3 className="font-display text-xl font-semibold mb-2.5 px-1">Recently Played</h3>
                  <div className="flex gap-3 overflow-x-auto duo-scroll pb-2">
                    {recentlyPlayed.slice(0, 8).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setPendingTrack(t)}
                        className="w-28 shrink-0 text-left group cursor-pointer"
                      >
                        <div className="w-28 h-28 rounded-2xl overflow-hidden shadow-xs mb-1.5">
                          <SafeImage
                            src={t.artwork}
                            alt={t.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                        <p className="text-xs font-semibold truncate">{t.title}</p>
                        <p className="text-[11px] text-[#786269] dark:text-[#B59DA5] truncate">{t.artist}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Results Card */}
              <div className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-1">
                  <p className="text-xs font-medium text-[#786269] dark:text-[#BBA4AC]">
                    {activeQueryLabel}
                  </p>
                  <div className="flex items-center gap-3 text-[11px]">
                    <a
                      href={getSpotifySearchUrl(searchInput)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#8F354E] dark:text-[#F0AEC0] hover:underline"
                    >
                      Open in Spotify
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={getYouTubeMusicSearchUrl(searchInput)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#786269] dark:text-[#BCA5AC] hover:underline"
                    >
                      YouTube Music
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {searching ? (
                  <div className="py-12 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
                    Loading full-length songs…
                  </div>
                ) : searchError ? (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-sm text-[#846D74] dark:text-[#B9A3AA] max-w-sm mx-auto">{searchError}</p>
                    <button
                      type="button"
                      onClick={() => setYtDrawerOpen(true)}
                      className="rounded-full bg-[#9E3E58] text-white px-5 py-2 text-xs font-medium cursor-pointer"
                    >
                      Paste a YouTube song link
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {searchResults.map((track) => renderTrack(track))}
                  </div>
                )}
              </div>

              <p className="text-[11px] text-[#846D74] dark:text-[#A9929A] leading-relaxed px-1">
                Powered by official YouTube Music streams for full-length original songs from artists worldwide. If a specific track blocks embedded playback, DUO automatically looks for a playable official upload — or use <strong>Open in Spotify</strong> anytime.
              </p>
            </div>
          )}

          {tab === 'queue' && (
            <div className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-5">
              <h3 className="font-display text-2xl font-semibold mb-3">Up Next Together</h3>
              {queue.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
                  Your shared queue is quiet. Tap + next to any song in Discover to line it up.
                </p>
              ) : (
                <div className="space-y-1">
                  {queue.map((entry) =>
                    renderTrack(
                      {
                        id: entry.trackId,
                        title: entry.title,
                        artist: entry.artist,
                        artwork: entry.artwork,
                        duration: entry.duration,
                        streamUrl: entry.streamUrl,
                      },
                      {
                        label: 'Remove from queue',
                        onClick: () => void removeFromQueue(entry.id),
                      }
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'favorites' && (
            <div className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-5">
              <h3 className="font-display text-2xl font-semibold mb-3">Our Favorites</h3>
              {favorites.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
                  Heart the songs that feel like us to keep them close forever.
                </p>
              ) : (
                <div className="space-y-1">
                  {favorites.map((entry) =>
                    renderTrack({
                      id: entry.trackId,
                      title: entry.title,
                      artist: entry.artist,
                      artwork: entry.artwork,
                      duration: entry.duration,
                      streamUrl: entry.streamUrl,
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'playlists' && (
            <div className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-5">
              {selectedPlaylist ? (
                <div>
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <button
                      type="button"
                      onClick={() => setSelectedPlaylist(null)}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8F354E] dark:text-[#F0AEC0] cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      All playlists
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deletePlaylist(selectedPlaylist.id);
                        setSelectedPlaylist(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9E2A3F] dark:text-[#F39DB0] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                  <h3 className="font-display text-3xl font-semibold">{selectedPlaylist.name}</h3>
                  {selectedPlaylist.description && (
                    <p className="text-sm text-[#786269] dark:text-[#BBA4AC] mt-1">{selectedPlaylist.description}</p>
                  )}
                  <div className="mt-4 space-y-1">
                    {playlistTracks.length === 0 ? (
                      <p className="py-8 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
                        No tracks yet. Add songs from Discover using the playlist icon.
                      </p>
                    ) : (
                      playlistTracks.map((entry) =>
                        renderTrack(
                          {
                            id: entry.trackId,
                            title: entry.title,
                            artist: entry.artist,
                            artwork: entry.artwork,
                            duration: entry.duration,
                            streamUrl: entry.streamUrl,
                          },
                          {
                            label: 'Remove from playlist',
                            onClick: () => void removeTrackFromPlaylist(selectedPlaylist.id, entry.trackId),
                          }
                        )
                      )
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <h3 className="font-display text-2xl font-semibold">Shared Playlists</h3>
                    <button
                      type="button"
                      onClick={() => setShowCreatePlaylist(!showCreatePlaylist)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#9E3E58] hover:bg-[#883249] text-white px-4 py-2 text-xs font-medium cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New playlist
                    </button>
                  </div>

                  {showCreatePlaylist && (
                    <form onSubmit={(e) => void handleCreatePlaylist(e)} className="mb-5 p-4 rounded-2xl bg-[#FAF3F5] dark:bg-[#271E22] space-y-3">
                      <input
                        type="text"
                        value={newPlName}
                        onChange={(e) => setNewPlName(e.target.value)}
                        maxLength={80}
                        placeholder="Playlist title (e.g. Late Night Drives)"
                        className="w-full h-10 rounded-xl bg-white dark:bg-[#1E171A] border border-[#EEDCE2] dark:border-[#3A2B31] px-3.5 text-sm focus:outline-none focus:border-[#B44D69]"
                      />
                      <input
                        type="text"
                        value={newPlDesc}
                        onChange={(e) => setNewPlDesc(e.target.value)}
                        maxLength={240}
                        placeholder="Short note (optional)"
                        className="w-full h-10 rounded-xl bg-white dark:bg-[#1E171A] border border-[#EEDCE2] dark:border-[#3A2B31] px-3.5 text-sm focus:outline-none focus:border-[#B44D69]"
                      />
                      <div className="flex gap-2">
                        <button type="submit" className="rounded-full bg-[#9E3E58] text-white px-5 py-2 text-xs font-medium cursor-pointer">
                          Create
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCreatePlaylist(false)}
                          className="rounded-full px-4 py-2 text-xs text-[#786269] dark:text-[#B9A3AA] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {playlists.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[#846D74] dark:text-[#B9A3AA]">
                      Create your first shared playlist together.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {playlists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => setSelectedPlaylist(pl)}
                          className="flex items-center gap-3 p-3 rounded-2xl border border-[#F0DCE2] dark:border-[#38292F] hover:bg-[#FAF3F5] dark:hover:bg-[#271E22] text-left transition-colors cursor-pointer"
                        >
                          <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 bg-[#F5E4E9] dark:bg-[#312329] flex items-center justify-center">
                            {pl.coverArt ? (
                              <SafeImage src={pl.coverArt} alt={pl.name} className="w-full h-full object-cover" />
                            ) : (
                              <ListMusic className="w-6 h-6 text-[#9E3E58] dark:text-[#EBA0B4]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">{pl.name}</p>
                            <p className="text-xs text-[#786269] dark:text-[#B9A3AA] tabular-nums">
                              {pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Add-to-Playlist Picker Modal */}
      {pickerTrack && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPickerTrack(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#3A2B30] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="font-display text-2xl font-semibold">Add to Playlist</h3>
              <button
                type="button"
                onClick={() => setPickerTrack(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FBEFF2] dark:hover:bg-[#312228] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#786269] dark:text-[#BBA4AC] mb-4 truncate">
              {pickerTrack.title} · {pickerTrack.artist}
            </p>
            {playlists.length === 0 ? (
              <div className="text-center py-4">
                <p className="text-sm text-[#786269] dark:text-[#BBA4AC] mb-3">
                  No playlists yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const t = pickerTrack;
                    setPickerTrack(null);
                    void createPlaylist('Our Favorites Mix', 'Songs we keep coming back to', t.artwork).then((id) => {
                      if (id) void addTrackToPlaylist(id, t);
                      showToast('Created playlist & added song');
                    });
                  }}
                  className="rounded-full bg-[#9E3E58] text-white px-5 py-2 text-xs font-medium cursor-pointer"
                >
                  Create &quot;Our Favorites Mix&quot;
                </button>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      void addTrackToPlaylist(pl.id, pickerTrack);
                      setPickerTrack(null);
                      showToast(`Added to ${pl.name}`);
                    }}
                    className="w-full flex items-center gap-3 p-3 rounded-2xl hover:bg-[#FBEFF2] dark:hover:bg-[#2F2127] text-left cursor-pointer"
                  >
                    <ListMusic className="w-4 h-4 text-[#9E3E58] dark:text-[#EBA0B4]" />
                    <span className="text-sm font-medium truncate">{pl.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ListenTogetherModal
        track={pendingTrack}
        partnerName={partnerName}
        partnerAvatar={partnerAvatar}
        onListenTogether={(track) => {
          setPendingTrack(null);
          void playTrack(track);
        }}
        onAddToQueue={(track) => {
          setPendingTrack(null);
          void addToQueue(track);
          showToast('Added to shared queue');
        }}
        onClose={() => setPendingTrack(null)}
      />
    </div>
  );
}

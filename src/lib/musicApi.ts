import { DUO_ASSETS } from './firebase';
import type { SongRef } from './types';

interface ApiTrack {
  id: string;
  videoId?: string;
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  duration?: number;
  streamUrl?: string;
}

// Instant in-memory search cache for zero-lag repeated searches & mood switching
const searchCache = new Map<string, { ts: number; rows: SongRef[] }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function mapApiTrack(raw: ApiTrack): SongRef | null {
  if (!raw || !raw.id || !raw.streamUrl || !isYouTubeStream(raw.streamUrl)) return null;
  const duration = Number(raw.duration ?? 0);
  return {
    id: raw.id.slice(0, 120),
    title: (raw.title || 'Untitled Song').trim().slice(0, 200),
    artist: (raw.artist || 'Artist').trim().slice(0, 160),
    artwork: (raw.artwork || DUO_ASSETS.musicDefault).slice(0, 600),
    duration: Number.isFinite(duration) && duration > 0 ? Math.min(14400, Math.round(duration)) : 0,
    streamUrl: raw.streamUrl.slice(0, 600),
  };
}

export async function searchFullTracks(query: string, signal?: AbortSignal): Promise<SongRef[]> {
  const key = query.trim().toLowerCase();
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.rows;
  }

  const url = key
    ? `/api/music/search?q=${encodeURIComponent(query.trim())}`
    : '/api/music/search';

  const res = await fetch(url, { signal });
  if (!res.ok) {
    let msg = 'Could not reach the music catalog right now. Please try again.';
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) msg = errBody.error;
    } catch {
      // keep default message
    }
    throw new Error(msg);
  }

  const json = (await res.json()) as { tracks?: ApiTrack[] };
  const rows = (Array.isArray(json.tracks) ? json.tracks : [])
    .map(mapApiTrack)
    .filter((t): t is SongRef => t !== null)
    .slice(0, 28);

  searchCache.set(key, { ts: Date.now(), rows });
  return rows;
}

export async function findEmbeddableFallback(
  title: string,
  artist: string,
  excludeVideoId: string
): Promise<SongRef | null> {
  try {
    const params = new URLSearchParams({
      title: title.slice(0, 120),
      artist: artist.slice(0, 80),
      exclude: excludeVideoId,
    });
    const res = await fetch(`/api/music/fallback?${params.toString()}`);
    if (!res.ok) return null;
    const json = (await res.json()) as { track?: ApiTrack | null };
    return json.track ? mapApiTrack(json.track) : null;
  } catch {
    return null;
  }
}

export function isYouTubeStream(streamUrl: string | undefined | null): boolean {
  return Boolean(streamUrl && streamUrl.startsWith('youtube:'));
}

export function getYouTubeIdFromStream(streamUrl: string | undefined | null): string | null {
  if (!streamUrl || !streamUrl.startsWith('youtube:')) return null;
  const id = streamUrl.slice('youtube:'.length).trim();
  return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
}

export function extractYouTubeId(input: string): string | null {
  const raw = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;

  try {
    const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    // Not a valid URL
  }
  return null;
}

export async function resolveYouTubeTrack(input: string): Promise<SongRef> {
  const videoId = extractYouTubeId(input);
  if (!videoId) {
    throw new Error('Please paste a valid YouTube or YouTube Music song link.');
  }

  try {
    const res = await fetch(`/api/music/resolve?id=${encodeURIComponent(videoId)}`);
    if (res.ok) {
      const data = (await res.json()) as { track?: ApiTrack };
      const mapped = data.track ? mapApiTrack(data.track) : null;
      if (mapped) return mapped;
    }
  } catch {
    // Fallback metadata still plays cleanly
  }

  return {
    id: `yt_${videoId}`,
    title: 'Original Song',
    artist: 'YouTube Music',
    artwork: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration: 0,
    streamUrl: `youtube:${videoId}`,
  };
}

export function getSpotifySearchUrl(q: string): string {
  const trimmed = q.trim();
  return trimmed
    ? `https://open.spotify.com/search/${encodeURIComponent(trimmed)}`
    : 'https://open.spotify.com/';
}

export function getYouTubeMusicSearchUrl(q: string): string {
  const trimmed = q.trim();
  return trimmed
    ? `https://music.youtube.com/search?q=${encodeURIComponent(trimmed)}`
    : 'https://music.youtube.com/';
}

export interface MoodShelfItem {
  query: string;
  title: string;
  subtitle: string;
  gradient: string;
}

export const MOOD_SHELVES: MoodShelfItem[] = [
  {
    query: 'Arijit Singh best songs',
    title: 'Arijit Singh',
    subtitle: 'Original hits & timeless melodies',
    gradient: 'linear-gradient(135deg, #D98FA3 0%, #9E425D 100%)',
  },
  {
    query: 'The Weeknd official songs',
    title: 'The Weeknd',
    subtitle: 'Late night classics & top hits',
    gradient: 'linear-gradient(135deg, #5F4A6A 0%, #2F2134 100%)',
  },
  {
    query: 'Bollywood evergreen hits',
    title: 'Bollywood Hits',
    subtitle: 'Pritam, Shreya, Atif & more',
    gradient: 'linear-gradient(135deg, #B96C7E 0%, #6D2F43 100%)',
  },
  {
    query: 'Ed Sheeran Taylor Swift songs',
    title: 'Pop Favorites',
    subtitle: 'Ed Sheeran, Taylor Swift & Bruno',
    gradient: 'linear-gradient(135deg, #C7A295 0%, #7D5B56 100%)',
  },
  {
    query: 'Punjabi hits AP Dhillon Diljit',
    title: 'Punjabi Vibes',
    subtitle: 'Diljit Dosanjh, AP Dhillon & Karan',
    gradient: 'linear-gradient(135deg, #8B6D7C 0%, #4E3743 100%)',
  },
  {
    query: 'Billie Eilish Lana Del Rey Coldplay',
    title: 'Dreamy Nights',
    subtitle: 'Billie Eilish, Lana & Coldplay',
    gradient: 'linear-gradient(135deg, #C986A5 0%, #7E3F62 100%)',
  },
];

export const ARTIST_CHIPS: string[] = [
  'Arijit Singh',
  'The Weeknd',
  'Shreya Ghoshal',
  'Atif Aslam',
  'Taylor Swift',
  'Ed Sheeran',
  'Diljit Dosanjh',
  'Billie Eilish',
  'Darshan Raval',
  'Coldplay',
  'Lana Del Rey',
  'AP Dhillon',
];

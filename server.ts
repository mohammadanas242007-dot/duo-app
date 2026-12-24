import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const YT_SEARCH_URL = 'https://www.youtube.com/results?search_query=';
const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;

const HOME_SEED_QUERIES = [
  'Arijit Singh Tum Hi Ho Kesariya Sajni official song',
  'The Weeknd Blinding Lights Die For You official audio',
  'Shreya Ghoshal Atif Aslam Tere Liye official song',
  'Ed Sheeran Taylor Swift Perfect Lover official audio',
];

const NOISE_TERMS = [
  'karaoke',
  'tribute',
  'originally performed',
  'in the style of',
  'ringtone',
  '8d audio',
  'slowed',
  'reverb',
  'nightcore',
  'chipmunk',
  'parody',
  'backing track',
  'piano cover',
  'guitar cover',
  'vocal cover',
  '(vocal)',
  'party tyme',
  'karaoke pro',
  'in-store music',
  'fitness',
  'instrumental version',
  'reaction',
  'tutorial',
  'lesson',
  'how to play',
  'jukebox',
  'nonstop',
  'non-stop',
  '1 hour',
  '2 hour',
  'full album',
  'live concert',
  'stage performance',
  'status video',
  'whatsapp status',
];

interface NormalizedTrack {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  duration: number;
  streamUrl: string;
}

interface CacheEntry {
  ts: number;
  tracks: NormalizedTrack[];
}

const searchCache = new Map<string, CacheEntry>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(ip);
  if (!existing || now > existing.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    return true;
  }
  if (existing.count >= 120) return false;
  existing.count += 1;
  return true;
}

interface MediaItem {
  id: string;
  url: string;
  alt: string;
  kind: 'gif' | 'sticker';
  width: number;
  height: number;
}

interface MediaCacheEntry {
  ts: number;
  items: MediaItem[];
}

const mediaCache = new Map<string, MediaCacheEntry>();
const TENOR_MEDIA_URL_RE = /^https:\/\/media1?\.tenor\.com\/[A-Za-z0-9_\-/.]+\.(?:gif|webp)$/;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function getMediaCache(key: string): MediaItem[] | null {
  const hit = mediaCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    mediaCache.delete(key);
    return null;
  }
  return hit.items;
}

function setMediaCache(key: string, items: MediaItem[]): void {
  if (mediaCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = mediaCache.keys().next().value;
    if (oldestKey) mediaCache.delete(oldestKey);
  }
  mediaCache.set(key, { ts: Date.now(), items });
}

function toTenorSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
}

async function searchTenorMedia(kind: 'gif' | 'sticker', rawQuery: string, limit = 30): Promise<MediaItem[]> {
  const slug = toTenorSlug(rawQuery) || (kind === 'sticker' ? 'cute' : 'trending');
  const suffix = kind === 'sticker' ? 'stickers' : 'gifs';
  const cacheKey = `${kind}:${slug}`;
  const cached = getMediaCache(cacheKey);
  if (cached) return cached;

  const targetUrl = `https://tenor.com/search/${encodeURIComponent(slug)}-${suffix}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(targetUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Upstream status ${res.status}`);
    }

    const html = await res.text();
    const seen = new Set<string>();
    const items: MediaItem[] = [];

    for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
      const tag = match[0];
      const srcMatch = tag.match(/\bsrc="(https:\/\/media1?\.tenor\.com\/[^"]+)"/i);
      if (!srcMatch) continue;
      const url = srcMatch[1];
      if (!TENOR_MEDIA_URL_RE.test(url)) continue;
      if (kind === 'sticker' && !url.endsWith('.webp')) continue;
      if (kind === 'gif' && !url.endsWith('.gif')) continue;
      if (seen.has(url)) continue;
      seen.add(url);

      const altMatch = tag.match(/\balt="([^"]*)"/i);
      const wMatch = tag.match(/\bwidth="([0-9.]+)"/i);
      const hMatch = tag.match(/\bheight="([0-9.]+)"/i);

      items.push({
        id: `${kind}_${items.length}_${url.split('/').slice(-2, -1)[0] || 'm'}`,
        url,
        alt: cleanText(decodeHtmlEntities(altMatch?.[1] || (kind === 'sticker' ? 'Sticker' : 'GIF')), 120),
        kind,
        width: Math.max(80, Math.round(Number(wMatch?.[1]) || 180)),
        height: Math.max(80, Math.round(Number(hMatch?.[1]) || 180)),
      });

      if (items.length >= limit) break;
    }

    if (items.length > 0) {
      setMediaCache(cacheKey, items);
    }
    return items;
  } finally {
    clearTimeout(timeout);
  }
}

function getCache(key: string): NormalizedTrack[] | null {
  const hit = searchCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    searchCache.delete(key);
    return null;
  }
  return hit.tracks;
}

function setCache(key: string, tracks: NormalizedTrack[]): void {
  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(key, { ts: Date.now(), tracks });
}

function parseDurationToSeconds(text: string): number {
  const trimmed = text.trim();
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(trimmed)) return 0;
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function cleanText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function cleanSongTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[\[\(](?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?(?:\s*video)?)|4k|8k|hd|full\s*song|audio|video)[\]\)]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyNoise(title: string, artist: string, queryLower: string): boolean {
  const hay = `${title} ${artist}`.toLowerCase();
  for (const term of NOISE_TERMS) {
    if (hay.includes(term) && !queryLower.includes(term)) {
      return true;
    }
  }
  if (!queryLower.includes('lofi') && !queryLower.includes('lo-fi')) {
    if (/\(\s*lo-?fi\s*\)/i.test(title) || /\blo-?fi\b/i.test(artist)) {
      return true;
    }
  }
  if (
    !queryLower.includes('cover') &&
    (/\bcovers?\b/i.test(artist) || /\(\s*cover\s*\)|cover\s+by\b|\|\s*cover\b/i.test(title))
  ) {
    return true;
  }
  if (!queryLower.includes('instrumental') && /\binstrumental\b/i.test(title)) {
    return true;
  }
  if (!queryLower.includes('remix') && !queryLower.includes('mashup') && /\b(mashup|dj\s+mix)\b/i.test(title)) {
    return true;
  }
  return false;
}

function officialScore(title: string, channel: string): number {
  let score = 0;
  const c = channel.toLowerCase();
  const t = title.toLowerCase();
  if (
    c.includes('vevo') ||
    c.includes('t-series') ||
    c.includes('sony music') ||
    c.includes('zee music') ||
    c.includes('yrf') ||
    c.includes('universal music') ||
    c.includes('warner records') ||
    c.includes('republic records') ||
    c.includes('tips official') ||
    c.includes('saregama') ||
    c.endsWith('- topic')
  ) {
    score += 4;
  }
  if (t.includes('official audio')) score += 3;
  if (t.includes('official music video') || t.includes('official video')) score += 2;
  if (t.includes('official lyric')) score += 1;
  return score;
}

interface YtRun {
  text?: string;
}

interface YtVideoRenderer {
  videoId?: string;
  title?: { runs?: YtRun[]; simpleText?: string };
  ownerText?: { runs?: YtRun[] };
  longBylineText?: { runs?: YtRun[] };
  lengthText?: { simpleText?: string };
  badges?: Array<{ metadataBadgeRenderer?: { style?: string; tooltip?: string } }>;
}

interface YtInitialData {
  contents?: {
    twoColumnSearchResultsRenderer?: {
      primaryContents?: {
        sectionListRenderer?: {
          contents?: Array<{
            itemSectionRenderer?: {
              contents?: Array<{
                videoRenderer?: YtVideoRenderer;
              }>;
            };
          }>;
        };
      };
    };
  };
}

async function queryYouTubeHtml(query: string, limit = 24): Promise<NormalizedTrack[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(`${YT_SEARCH_URL}${encodeURIComponent(query)}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Upstream status ${res.status}`);
    }

    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
    if (!match) {
      throw new Error('Could not parse YouTube search response');
    }

    const data = JSON.parse(match[1]) as YtInitialData;
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents || [];

    const qLower = query.toLowerCase();
    const allowLong = /\b(jukebox|mix|mashup|album|nonstop|hour|concert)\b/i.test(qLower);
    const seen = new Set<string>();
    const scored: Array<{ score: number; track: NormalizedTrack }> = [];

    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const v = item?.videoRenderer;
        if (!v || !v.videoId || !YT_ID_RE.test(v.videoId)) continue;
        if (seen.has(v.videoId)) continue;

        const rawTitle = cleanText(
          v.title?.runs?.map((r) => r.text || '').join('') || v.title?.simpleText || '',
          200
        );
        if (!rawTitle) continue;

        const channel = cleanText(
          v.ownerText?.runs?.map((r) => r.text || '').join('') ||
            v.longBylineText?.runs?.map((r) => r.text || '').join('') ||
            'Official Artist',
          160
        );

        const durText = v.lengthText?.simpleText || '';
        const duration = parseDurationToSeconds(durText);
        // Reject live streams (0s), shorts (<45s), and 1-hour jukeboxes (>10m unless asked)
        if (duration < 45) continue;
        if (!allowLong && duration > 600) continue;

        if (isLikelyNoise(rawTitle, channel, qLower)) continue;

        const hasVerifiedBadge = Boolean(
          v.badges?.some((b) =>
            /OFFICIAL_ARTIST|VERIFIED/i.test(b.metadataBadgeRenderer?.style || '')
          )
        );
        const title = cleanText(cleanSongTitle(rawTitle) || rawTitle, 200);
        const artwork = `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

        seen.add(v.videoId);
        scored.push({
          score: officialScore(rawTitle, channel) + (hasVerifiedBadge ? 4 : 0),
          track: {
            id: `yt_${v.videoId}`,
            videoId: v.videoId,
            title,
            artist: channel.replace(/\s*-\s*Topic$/i, '').trim() || 'Official Artist',
            album: '',
            artwork,
            duration: Math.min(14400, duration),
            streamUrl: `youtube:${v.videoId}`,
          },
        });
      }
    }

    // Keep natural relevance order while giving verified/official uploads a gentle top boost
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.track);
  } finally {
    clearTimeout(timeout);
  }
}

async function getHomeHits(): Promise<NormalizedTrack[]> {
  const cached = getCache('__home__');
  if (cached) return cached;

  const batches = await Promise.allSettled(
    HOME_SEED_QUERIES.map((q) => queryYouTubeHtml(q, 8))
  );

  const seen = new Set<string>();
  const combined: NormalizedTrack[] = [];

  const lists = batches
    .filter((b): b is PromiseFulfilledResult<NormalizedTrack[]> => b.status === 'fulfilled')
    .map((b) => b.value);

  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const list of lists) {
      const t = list[i];
      if (!t || seen.has(t.videoId)) continue;
      seen.add(t.videoId);
      combined.push(t);
      if (combined.length >= 24) break;
    }
    if (combined.length >= 24) break;
  }

  if (combined.length > 0) {
    setCache('__home__', combined);
  }
  return combined;
}

async function resolveVideoMetadata(videoId: string): Promise<NormalizedTrack> {
  let title = 'Original Song';
  let artist = 'YouTube Music';
  const artwork = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (res.ok) {
      const data = (await res.json()) as { title?: string; author_name?: string };
      if (data.title) title = cleanText(data.title, 200) || title;
      if (data.author_name) artist = cleanText(data.author_name, 160) || artist;
    }
  } catch {
    // Fallback metadata still plays cleanly
  }

  return {
    id: `yt_${videoId}`,
    videoId,
    title,
    artist,
    album: '',
    artwork,
    duration: 0,
    streamUrl: `youtube:${videoId}`,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use('/api/music', (req, res, next) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    next();
  });

  app.get('/api/music/search', async (req, res) => {
    try {
      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      if (rawQ.length > 120) {
        res.status(400).json({ error: 'Search query is too long.' });
        return;
      }

      if (!rawQ) {
        const tracks = await getHomeHits();
        res.json({ tracks });
        return;
      }

      const cacheKey = `q:${rawQ.toLowerCase()}`;
      const cached = getCache(cacheKey);
      if (cached) {
        res.json({ tracks: cached });
        return;
      }

      const searchTerm = /\b(song|audio|video|lyrics?|official|live|remix)\b/i.test(rawQ)
        ? rawQ
        : `${rawQ} official song`;

      let tracks = await queryYouTubeHtml(searchTerm, 24);
      if (tracks.length < 4) {
        tracks = await queryYouTubeHtml(rawQ, 24);
      }

      setCache(cacheKey, tracks);
      res.json({ tracks });
    } catch {
      res.status(502).json({ error: 'Could not reach the music catalog right now. Please try again.' });
    }
  });

  app.get('/api/music/resolve', async (req, res) => {
    try {
      const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      if (!YT_ID_RE.test(rawId)) {
        res.status(400).json({ error: 'Invalid YouTube video ID.' });
        return;
      }
      const track = await resolveVideoMetadata(rawId);
      res.json({ track });
    } catch {
      res.status(502).json({ error: 'Could not load song details right now.' });
    }
  });

  app.get('/api/music/fallback', async (req, res) => {
    try {
      const title = cleanText(typeof req.query.title === 'string' ? req.query.title : '', 120);
      const artist = cleanText(typeof req.query.artist === 'string' ? req.query.artist : '', 80);
      const excludeId = typeof req.query.exclude === 'string' ? req.query.exclude.trim() : '';

      if (!title) {
        res.status(400).json({ error: 'Missing track title.' });
        return;
      }

      const query = `${title} ${artist} official audio`.trim();
      const cacheKey = `fallback:${query.toLowerCase()}`;
      let candidates = getCache(cacheKey);
      if (!candidates) {
        candidates = await queryYouTubeHtml(query, 10);
        setCache(cacheKey, candidates);
      }

      const alt = candidates.find((c) => c.videoId !== excludeId) || null;
      res.json({ track: alt });
    } catch {
      res.status(502).json({ error: 'Could not find an alternate playable upload.' });
    }
  });

  app.use('/api/media', (req, res, next) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    next();
  });

  app.get('/api/media/search', async (req, res) => {
    try {
      const kindParam = typeof req.query.kind === 'string' ? req.query.kind.trim().toLowerCase() : 'gif';
      const kind: 'gif' | 'sticker' = kindParam === 'sticker' ? 'sticker' : 'gif';
      const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';

      if (rawQ.length > 80) {
        res.status(400).json({ error: 'Search query is too long.' });
        return;
      }

      const items = await searchTenorMedia(kind, rawQ, 32);
      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Could not load GIFs or stickers right now. Please try again.' });
    }
  });

  // Unknown API routes return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DUO server listening on http://localhost:${PORT}`);
  });
}

void startServer();

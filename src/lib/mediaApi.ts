export interface RemoteMediaItem {
  id: string;
  url: string;
  alt: string;
  kind: 'gif' | 'sticker';
  width: number;
  height: number;
}

export const TENOR_MEDIA_URL_RE = /^https:\/\/media1?\.tenor\.com\/[A-Za-z0-9_\-/.]+\.(?:gif|webp)$/;

const clientCache = new Map<string, { ts: number; items: RemoteMediaItem[] }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export const MEDIA_MOOD_CHIPS = [
  'Cute',
  'Hug',
  'Miss you',
  'Kiss',
  'Good night',
  'Laugh',
  'Happy',
  'Cat',
  'Heart',
  'Dance',
  'Flowers',
  'Sleepy',
];

export function isValidRemoteMediaUrl(url: string): boolean {
  return TENOR_MEDIA_URL_RE.test(url);
}

export async function searchMedia(
  kind: 'gif' | 'sticker',
  query: string,
  signal?: AbortSignal
): Promise<RemoteMediaItem[]> {
  const cleanQ = query.trim().slice(0, 80);
  const key = `${kind}:${cleanQ.toLowerCase()}`;
  const hit = clientCache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
    return hit.items;
  }

  const res = await fetch(
    `/api/media/search?kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(cleanQ)}`,
    { signal }
  );

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || 'Could not load GIFs or stickers right now.');
  }

  const data = (await res.json()) as { items?: RemoteMediaItem[] };
  const items = Array.isArray(data.items)
    ? data.items.filter((i) => i && typeof i.url === 'string' && isValidRemoteMediaUrl(i.url))
    : [];

  clientCache.set(key, { ts: Date.now(), items });
  return items;
}

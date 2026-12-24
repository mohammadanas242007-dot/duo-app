import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { MEDIA_MOOD_CHIPS, searchMedia, type RemoteMediaItem } from '../lib/mediaApi';
import { DUO_STICKERS, StickerIllustration } from './DuoIcons';

export type MediaTrayTab = 'gif' | 'sticker' | 'emoji';

const EMOJI_LIBRARY: Array<{ char: string; tags: string }> = [
  { char: '💗', tags: 'heart pink cute' },
  { char: '❤️', tags: 'heart red warm' },
  { char: '💕', tags: 'hearts two cute' },
  { char: '💞', tags: 'hearts spin' },
  { char: '💓', tags: 'heart beat' },
  { char: '🤍', tags: 'heart white pure' },
  { char: '💖', tags: 'heart sparkle' },
  { char: '💘', tags: 'heart arrow' },
  { char: '🥰', tags: 'smile blush warm happy' },
  { char: '😍', tags: 'heart eyes smile' },
  { char: '😘', tags: 'kiss blow cute' },
  { char: '😚', tags: 'kiss blush' },
  { char: '🥺', tags: 'pleading cute miss you soft' },
  { char: '🥹', tags: 'holding tears happy touched' },
  { char: '🤗', tags: 'hug warm cuddle' },
  { char: '😊', tags: 'smile happy warm' },
  { char: '☺️', tags: 'blush soft smile' },
  { char: '😉', tags: 'wink playful' },
  { char: '😌', tags: 'peace calm cozy' },
  { char: '🤭', tags: 'giggle shy cute' },
  { char: '😂', tags: 'laugh funny joy' },
  { char: '🤣', tags: 'laugh crying funny' },
  { char: '😭', tags: 'cry miss sad dramatic' },
  { char: '😅', tags: 'nervous laugh sweat' },
  { char: '😎', tags: 'cool shades' },
  { char: '🤤', tags: 'yum food crave' },
  { char: '😴', tags: 'sleep night tired' },
  { char: '🥱', tags: 'yawn sleepy night' },
  { char: '🙈', tags: 'shy monkey hide cute' },
  { char: '🙊', tags: 'oops monkey quiet' },
  { char: '🫶', tags: 'heart hands thank you' },
  { char: '🤝', tags: 'hands together promise' },
  { char: '🤞', tags: 'fingers crossed luck' },
  { char: '✌️', tags: 'peace two' },
  { char: '👍', tags: 'thumbs up yes good' },
  { char: '👏', tags: 'clap proud yay' },
  { char: '🙌', tags: 'yay celebrate hands' },
  { char: '🙏', tags: 'please thank you grateful' },
  { char: '🌹', tags: 'rose flower red romantic' },
  { char: '🌸', tags: 'flower blossom pink' },
  { char: '💐', tags: 'bouquet flowers gift' },
  { char: '🌷', tags: 'tulip flower pink' },
  { char: '✨', tags: 'sparkle magic shine' },
  { char: '⭐', tags: 'star shine' },
  { char: '🌙', tags: 'moon night good night' },
  { char: '☁️', tags: 'cloud sky soft' },
  { char: '🌈', tags: 'rainbow colorful happy' },
  { char: '🔥', tags: 'fire hot wow' },
  { char: '🦋', tags: 'butterfly pretty' },
  { char: '🧸', tags: 'teddy bear hug cute' },
  { char: '🐱', tags: 'cat cute meow' },
  { char: '🐰', tags: 'bunny rabbit cute' },
  { char: '🐶', tags: 'dog puppy cute' },
  { char: '☕', tags: 'coffee tea morning cozy' },
  { char: '🧋', tags: 'boba tea drink' },
  { char: '🍓', tags: 'strawberry sweet berry' },
  { char: '🍰', tags: 'cake sweet birthday' },
  { char: '🍫', tags: 'chocolate sweet' },
  { char: '🎶', tags: 'music song notes listen' },
  { char: '🎧', tags: 'headphones music listen' },
  { char: '📸', tags: 'camera photo memory' },
  { char: '💌', tags: 'letter note message' },
  { char: '🎁', tags: 'gift present surprise' },
  { char: '🎉', tags: 'party celebrate yay' },
  { char: '💯', tags: 'hundred true best' },
  { char: '👑', tags: 'crown king queen best' },
];

interface ChatMediaDrawerProps {
  open: boolean;
  activeTab: MediaTrayTab;
  chatEmojiSize: number;
  onChangeTab: (tab: MediaTrayTab) => void;
  onPickEmoji: (emoji: string) => void;
  onSendSticker: (stickerIdOrUrl: string) => void;
  onSendGif: (gifUrl: string) => void;
  onClose: () => void;
}

export function ChatMediaDrawer({
  open,
  activeTab,
  chatEmojiSize,
  onChangeTab,
  onPickEmoji,
  onSendSticker,
  onSendGif,
  onClose,
}: ChatMediaDrawerProps) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<RemoteMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  // Fetch GIFs or animated stickers whenever tab or search changes
  useEffect(() => {
    if (!open || activeTab === 'emoji') return;

    const trimmed = query.trim();
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setError('');

      void searchMedia(activeTab, trimmed, ctrl.signal)
        .then((rows) => {
          if (ctrl.signal.aborted) return;
          setItems(rows);
          if (rows.length === 0) {
            setError(
              activeTab === 'gif'
                ? 'No GIFs found. Try another word like "hug" or "happy".'
                : 'No stickers found. Try another word like "cute" or "cat".'
            );
          }
        })
        .catch((err) => {
          if (ctrl.signal.aborted) return;
          setError(err instanceof Error ? err.message : 'Could not load results right now.');
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, trimmed ? 320 : 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, activeTab, query]);

  const filteredEmojis = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EMOJI_LIBRARY;
    return EMOJI_LIBRARY.filter((e) => e.tags.includes(q) || e.char.includes(q));
  }, [query]);

  const filteredBuiltInStickers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DUO_STICKERS;
    return DUO_STICKERS.filter((s) => s.label.toLowerCase().includes(q) || s.id.includes(q));
  }, [query]);

  if (!open) return null;

  return (
    <div className="shrink-0 bg-white dark:bg-[#1E171A] border-t border-[#F0DCE2] dark:border-[#33262B] px-3 sm:px-4 pt-2.5 pb-2.5 animate-duo-fade-in">
      <div className="max-w-3xl mx-auto flex flex-col max-h-[42dvh] sm:max-h-[320px]">
        {/* Top Search Row */}
        <div className="flex items-center gap-2 mb-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#8C7179] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeTab === 'gif'
                  ? 'Search GIFs…'
                  : activeTab === 'sticker'
                  ? 'Search stickers…'
                  : 'Search emojis…'
              }
              aria-label={`Search ${activeTab}s`}
              className="w-full h-9 rounded-full bg-[#F7EFF2] dark:bg-[#2B2025] pl-8 pr-8 text-sm text-[#2B1F23] dark:text-[#F8ECEF] placeholder:text-[#967D85] dark:placeholder:text-[#937B83] focus:outline-none focus:ring-1 focus:ring-[#CFA0AE] dark:focus:ring-[#7B4958]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="w-7 h-7 rounded-full absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center text-[#8C7179] hover:bg-[#EBDAE0] dark:hover:bg-[#3A2B31] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close picker"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#786269] dark:text-[#B9A3AA] hover:bg-[#FBEFF2] dark:hover:bg-[#2E2126] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Tabs (Instagram style: GIFs | Stickers | Emojis) */}
        <div className="flex items-center gap-1 p-0.5 rounded-full bg-[#F8EDF0] dark:bg-[#2A1F24] mb-2">
          {([
            { id: 'gif', label: 'GIFs' },
            { id: 'sticker', label: 'Stickers' },
            { id: 'emoji', label: 'Emojis' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                onChangeTab(tab.id);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-[#3A2B31] text-[#8F354E] dark:text-[#F5C5D2] shadow-xs'
                  : 'text-[#786269] dark:text-[#B9A3AA]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Quick Mood Search Chips for GIFs & Stickers */}
        {activeTab !== 'emoji' && (
          <div className="flex items-center gap-1.5 overflow-x-auto duo-scroll pb-2 shrink-0">
            {MEDIA_MOOD_CHIPS.map((chip) => {
              const active = query.trim().toLowerCase() === chip.toLowerCase();
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setQuery(active ? '' : chip)}
                  className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#9E3E58] text-white'
                      : 'bg-[#FAF2F5] dark:bg-[#291F24] text-[#6B545C] dark:text-[#C8B2B9] hover:bg-[#F3DFE5] dark:hover:bg-[#36272E]'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Content Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto duo-scroll pr-0.5">
          {activeTab === 'emoji' ? (
            filteredEmojis.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#877077] dark:text-[#A9929A]">
                No matching emojis.
              </p>
            ) : (
              <div className="grid grid-cols-7 sm:grid-cols-10 gap-1 pb-1">
                {filteredEmojis.map((em) => (
                  <button
                    key={em.char}
                    type="button"
                    onClick={() => onPickEmoji(em.char)}
                    style={{ fontSize: `${Math.min(28, Math.max(20, Math.round(chatEmojiSize * 0.72)))}px` }}
                    className="aspect-square rounded-2xl hover:bg-[#FBEFF2] dark:hover:bg-[#2F2127] flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                  >
                    {em.char}
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-3 pb-1">
              {activeTab === 'sticker' && filteredBuiltInStickers.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8F767E] dark:text-[#AD959D] px-1 mb-1.5">
                    DUO Originals
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {filteredBuiltInStickers.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onSendSticker(s.id)}
                        className="flex justify-center transition-transform hover:scale-[1.03] active:scale-[0.96] cursor-pointer"
                      >
                        <StickerIllustration stickerId={s.id} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                {activeTab === 'sticker' && (
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8F767E] dark:text-[#AD959D] px-1 mb-1.5">
                    {query.trim() ? `Stickers for "${query.trim()}"` : 'Animated Stickers'}
                  </p>
                )}

                {loading ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#846D74] dark:text-[#B9A3AA]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#9E3E58] dark:text-[#F0AEC0]" />
                    <span>Finding {activeTab === 'gif' ? 'GIFs' : 'stickers'}…</span>
                  </div>
                ) : error ? (
                  <p className="py-8 text-center text-xs text-[#877077] dark:text-[#A9929A]">
                    {error}
                  </p>
                ) : activeTab === 'gif' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSendGif(item.url)}
                        aria-label={item.alt}
                        className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#F7EFF2] dark:bg-[#2A2024] hover:ring-2 hover:ring-[#B44D69] active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <img
                          src={item.url}
                          alt={item.alt}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSendSticker(item.url)}
                        aria-label={item.alt}
                        className="relative aspect-square rounded-2xl p-1.5 bg-[#FAF4F6] dark:bg-[#281E22] hover:bg-[#F3E2E8] dark:hover:bg-[#35262D] active:scale-[0.95] transition-all flex items-center justify-center cursor-pointer"
                      >
                        <img
                          src={item.url}
                          alt={item.alt}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

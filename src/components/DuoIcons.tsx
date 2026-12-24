import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

export interface DuoSticker {
  id: string;
  label: string;
  accent: string;
  bg: string;
}

export const DUO_STICKERS: DuoSticker[] = [
  { id: 'miss_you', label: 'Miss you', accent: '#B44D69', bg: '#FCECEF' },
  { id: 'big_hug', label: 'Warm hug', accent: '#9E4B63', bg: '#FAF0F3' },
  { id: 'always_you', label: 'Always you', accent: '#8F354E', bg: '#F9E6EC' },
  { id: 'good_night', label: 'Good night', accent: '#6B4E71', bg: '#F3EEF5' },
  { id: 'thinking', label: 'Thinking of you', accent: '#A85B6E', bg: '#FCF2EE' },
  { id: 'forever', label: 'Just us two', accent: '#9B425B', bg: '#FBEFF2' },
];

export const QUICK_EMOJIS = ['💗', '🥰', '😘', '🥺', '🤍', '🌹', '✨', '🌙', '☕', '🎶', '🤗', '😊', '😭', '❤️'];
export const REACTION_EMOJIS = ['💗', '🥰', '😂', '🥺', '🌹', '🔥'];

export function StickerIllustration({ stickerId }: { stickerId: string }) {
  const sticker = DUO_STICKERS.find((s) => s.id === stickerId) ?? DUO_STICKERS[0];

  return (
    <div
      className="inline-flex flex-col items-center justify-center rounded-3xl px-5 py-4 border border-[#F0D6DE] dark:border-[#49323A] select-none min-w-[136px]"
      style={{ backgroundColor: sticker.bg }}
    >
      <svg
        viewBox="0 0 64 56"
        className="w-12 h-11 mb-1.5"
        fill="none"
        aria-hidden="true"
      >
        {stickerId === 'good_night' ? (
          <>
            <path
              d="M40 10c-9.5 1.8-16.5 10.2-16.5 20.2 0 11.4 9.2 20.6 20.6 20.6 4.1 0 7.9-1.2 11.1-3.3C51.3 51.3 45.9 53.5 40 53.5 27.6 53.5 17.5 43.4 17.5 31S27.6 8.5 40 8.5v1.5z"
              fill={sticker.accent}
              fillOpacity="0.88"
            />
            <circle cx="48" cy="18" r="2.2" fill={sticker.accent} fillOpacity="0.6" />
            <circle cx="15" cy="16" r="1.6" fill={sticker.accent} fillOpacity="0.45" />
          </>
        ) : stickerId === 'big_hug' ? (
          <>
            <circle cx="24" cy="28" r="14" fill={sticker.accent} fillOpacity="0.22" stroke={sticker.accent} strokeWidth="2.5" />
            <circle cx="40" cy="28" r="14" fill={sticker.accent} fillOpacity="0.34" stroke={sticker.accent} strokeWidth="2.5" />
            <path d="M27 28.5c0-2.6 5-3.4 5-.2 0-3.2 5-2.4 5 .2 0 3.2-5 6.3-5 6.3s-5-3.1-5-6.3z" fill={sticker.accent} />
          </>
        ) : stickerId === 'forever' ? (
          <>
            <path
              d="M14 28c0-6.6 5.4-12 12-12 6.8 0 10 12 12 12s5.2 12 12 12c6.6 0 12-5.4 12-12s-5.4-12-12-12c-6.8 0-10 12-12 12s-5.2 12-12 12c-6.6 0-12-5.4-12-12z"
              stroke={sticker.accent}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path d="M32 10l1.4 3.6L37 15l-3.6 1.4L32 20l-1.4-3.6L27 15l3.6-1.4L32 10z" fill={sticker.accent} />
          </>
        ) : (
          <>
            <path
              d="M32 49S10 36.2 10 20.8C10 13.8 15.6 8.5 22.2 8.5c4.3 0 8.1 2.2 9.8 5.7 1.7-3.5 5.5-5.7 9.8-5.7C48.4 8.5 54 13.8 54 20.8 54 36.2 32 49 32 49z"
              fill={sticker.accent}
              fillOpacity="0.9"
            />
            <path
              d="M21 17.5c-2.5.7-4.3 2.8-4.6 5.4"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeOpacity="0.72"
            />
          </>
        )}
      </svg>
      <span
        className="font-display text-lg font-semibold tracking-wide leading-none"
        style={{ color: sticker.accent }}
      >
        {sticker.label}
      </span>
    </div>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#FBEFF2] via-[#F7E5EA] to-[#F3EBE5] dark:from-[#2C2024] dark:via-[#241B1F] dark:to-[#1E1719] text-[#A26879] dark:text-[#C59BA7] ${className}`}
        aria-label={alt}
      >
        <ImageIcon className="w-6 h-6 opacity-70" />
        {fallbackLabel && (
          <span className="mt-1.5 text-[11px] font-medium px-2 text-center truncate max-w-full">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

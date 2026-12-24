import { useEffect } from 'react';
import { Headphones, Plus, X } from 'lucide-react';
import { formatDuration } from '../lib/imageUtils';
import type { SongRef } from '../lib/types';
import { SafeImage } from './DuoIcons';

interface ListenTogetherModalProps {
  track: SongRef | null;
  partnerName: string;
  partnerAvatar: string;
  onListenTogether: (track: SongRef) => void;
  onAddToQueue?: (track: SongRef) => void;
  onClose: () => void;
}

export function ListenTogetherModal({
  track,
  partnerName,
  partnerAvatar,
  onListenTogether,
  onAddToQueue,
  onClose,
}: ListenTogetherModalProps) {
  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, onClose]);

  if (!track) return null;

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-duo-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="listen-together-title"
        className="w-full sm:max-w-sm rounded-t-[2rem] sm:rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#3A2B30] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl animate-duo-float-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#EAD6DC] dark:bg-[#3F2E35] sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SafeImage
              src={track.artwork}
              alt={track.title}
              className="w-16 h-16 rounded-2xl object-cover shrink-0 shadow-sm"
            />
            <div className="min-w-0">
              <h3
                id="listen-together-title"
                className="font-display text-2xl font-semibold leading-tight text-[#2B1F23] dark:text-[#F8ECEF] truncate"
              >
                {track.title}
              </h3>
              <p className="mt-0.5 text-xs text-[#786269] dark:text-[#BCA5AC] truncate tabular-nums">
                {track.artist}
                {track.duration > 0 ? ` · ${formatDuration(track.duration)}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#7E666D] dark:text-[#C0AAB1] hover:bg-[#FBEFF2] dark:hover:bg-[#312228] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 flex items-center gap-2.5 rounded-2xl bg-[#FAF3F5] dark:bg-[#2A2024] px-3.5 py-2.5">
          <SafeImage
            src={partnerAvatar}
            alt={partnerName}
            className="w-7 h-7 rounded-full object-cover ring-2 ring-[#F2D5DF] dark:ring-[#4A323B] shrink-0"
          />
          <p className="text-xs text-[#6B545C] dark:text-[#C8B2B9] leading-snug">
            Starts synced playback live on both your phone and{' '}
            <span className="font-semibold text-[#2B1F23] dark:text-[#F8ECEF]">{partnerName}</span>&apos;s.
          </p>
        </div>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={() => onListenTogether(track)}
            className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-full bg-[#9E3E58] hover:bg-[#883249] active:scale-[0.985] text-white px-6 py-3 text-sm font-semibold shadow-[0_12px_26px_-12px_rgba(158,62,88,0.65)] transition-all cursor-pointer"
          >
            <Headphones className="w-4 h-4 shrink-0" />
            <span>Listen to this song together</span>
          </button>

          <div className="flex items-center gap-2">
            {onAddToQueue && (
              <button
                type="button"
                onClick={() => onAddToQueue(track)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FBEFF2] dark:bg-[#312128] hover:bg-[#F3DAE2] dark:hover:bg-[#3F2B34] text-[#8F354E] dark:text-[#F2BAC9] px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add to queue
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`${onAddToQueue ? 'px-5' : 'w-full'} min-h-[44px] rounded-full border border-[#EEDCE2] dark:border-[#3D2D33] hover:bg-[#FAF3F5] dark:hover:bg-[#2A2024] text-[#786269] dark:text-[#C5AEB5] text-xs font-medium transition-colors cursor-pointer`}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

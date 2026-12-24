import { Pause, Play, SkipForward } from 'lucide-react';
import { useMusic, useMusicProgress } from '../context/MusicContext';
import { SafeImage } from './DuoIcons';

function MiniProgressLine({ fallbackDuration }: { fallbackDuration: number }) {
  const { localTime, audioDuration } = useMusicProgress();
  const duration = audioDuration || fallbackDuration || 1;
  const pct = Math.min(100, Math.max(0, (localTime / duration) * 100));

  return (
    <div className="h-[2.5px] w-full bg-[#F5E4E9] dark:bg-[#32242A] overflow-hidden">
      <div
        className="h-full bg-[#9E3E58] dark:bg-[#F4B6C7] origin-left transition-transform duration-200 will-change-transform"
        style={{ transform: `scaleX(${pct / 100})` }}
      />
    </div>
  );
}

export function MiniPlayer({ onOpenMusic }: { onOpenMusic: () => void }) {
  const { musicState, needsUnlock, unlockAudio, togglePlayPause, skipNext } = useMusic();

  if (!musicState?.trackId) return null;

  return (
    <div className="shrink-0 bg-white/95 dark:bg-[#20181B]/95 backdrop-blur-md border-t border-[#F0DCE2] dark:border-[#36272D]">
      <MiniProgressLine fallbackDuration={musicState.duration} />
      <div className="flex items-center gap-3 px-4 py-2 max-w-5xl mx-auto">
        <button
          type="button"
          onClick={onOpenMusic}
          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
        >
          <SafeImage
            src={musicState.artwork}
            alt={musicState.title}
            className="w-10 h-10 rounded-xl object-cover shrink-0 shadow-xs"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#2B1F23] dark:text-[#F8ECEF] truncate">
              {musicState.title}
            </p>
            <p className="text-xs text-[#786269] dark:text-[#BCA5AC] truncate">
              {needsUnlock ? 'Tap play to sync audio' : musicState.artist}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => void (needsUnlock ? unlockAudio() : togglePlayPause())}
          aria-label={musicState.isPlaying && !needsUnlock ? 'Pause music' : 'Play music'}
          className="w-10 h-10 rounded-full bg-[#9E3E58] text-white flex items-center justify-center shrink-0 active:scale-95 transition-transform cursor-pointer"
        >
          {musicState.isPlaying && !needsUnlock ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void skipNext()}
          aria-label="Skip to next song"
          className="w-10 h-10 rounded-full text-[#6D4753] dark:text-[#DDC2CA] hover:bg-[#FBEFF2] dark:hover:bg-[#312228] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <SkipForward className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

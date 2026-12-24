import { useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Pause, Play } from 'lucide-react';
import { db } from '../lib/firebase';
import { formatDuration } from '../lib/imageUtils';

interface CachedVoice {
  audioData: string;
  duration: number;
  waveform: number[];
}

const voiceCache = new Map<string, CachedVoice>();
const DEFAULT_WAVE = [22, 38, 52, 30, 68, 84, 60, 44, 72, 90, 56, 40, 62, 78, 50, 34, 66, 82, 48, 36, 58, 70, 42, 28, 54, 46, 32, 24];

export function ChatVoiceBubble({
  voiceId,
  fallbackDuration = 0,
  isMine,
}: {
  voiceId: string;
  fallbackDuration?: number;
  isMine: boolean;
}) {
  const [voice, setVoice] = useState<CachedVoice | null>(() => voiceCache.get(voiceId) || null);
  const [loading, setLoading] = useState(!voiceCache.has(voiceId));
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(fallbackDuration);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!voiceId) return;
    if (voiceCache.has(voiceId)) {
      const cached = voiceCache.get(voiceId) || null;
      setVoice(cached);
      if (cached?.duration) setDuration(cached.duration);
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'chat_voices', voiceId));
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data();
          const wf = Array.isArray(data.waveform)
            ? data.waveform.map((n) => Math.max(12, Math.min(100, Number(n) || 20)))
            : DEFAULT_WAVE;
          const entry: CachedVoice = {
            audioData: String(data.audioData || ''),
            duration: Number(data.duration || fallbackDuration || 0),
            waveform: wf.length > 0 ? wf : DEFAULT_WAVE,
          };
          if (entry.audioData) {
            voiceCache.set(voiceId, entry);
            setVoice(entry);
            setDuration(entry.duration);
          }
        }
      } catch {
        // Leave graceful unavailable state
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [voiceId, fallbackDuration]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  const ensureAudio = (): HTMLAudioElement | null => {
    if (!voice?.audioData) return null;
    if (!audioRef.current) {
      const el = new Audio(voice.audioData);
      el.preload = 'metadata';
      el.playbackRate = rate;
      el.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setDuration(el.duration);
        }
      });
      el.addEventListener('timeupdate', () => {
        setCurrentTime(el.currentTime || 0);
      });
      el.addEventListener('ended', () => {
        setPlaying(false);
        setCurrentTime(0);
      });
      el.addEventListener('pause', () => {
        setPlaying(false);
      });
      el.addEventListener('play', () => {
        setPlaying(true);
      });
      audioRef.current = el;
    }
    return audioRef.current;
  };

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = ensureAudio();
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      window.dispatchEvent(new Event('duo-local-pause-music'));
      try {
        await el.play();
      } catch {
        setPlaying(false);
      }
    }
  };

  const handleSeekBar = (idx: number, totalBars: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const el = ensureAudio();
    const total = duration || voice?.duration || 0;
    if (!el || total <= 0) return;
    const next = Math.max(0, Math.min(total, ((idx + 0.5) / totalBars) * total));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  if (loading) {
    return (
      <div
        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-3xl min-w-[225px] ${
          isMine
            ? 'bg-[#9E3E58] text-white/80 rounded-br-lg'
            : 'bg-white dark:bg-[#261D20] text-[#8A7178] dark:text-[#BBA4AC] border border-[#F0DCE2] dark:border-[#3A2B30] rounded-bl-lg'
        }`}
      >
        <div className="w-9 h-9 rounded-full bg-current/15 shrink-0" />
        <span className="text-xs">Loading voice note…</span>
      </div>
    );
  }

  if (!voice?.audioData) {
    return (
      <div className="px-4 py-2.5 rounded-3xl text-xs bg-[#F8EDF0] dark:bg-[#2A1F24] text-[#786269] dark:text-[#B9A3AA]">
        Voice note unavailable
      </div>
    );
  }

  const bars = voice.waveform;
  const totalDur = duration || voice.duration || 0;
  const progress = totalDur > 0 ? Math.min(1, currentTime / totalDur) : 0;
  const displaySec = playing || currentTime > 0 ? currentTime : totalDur;

  return (
    <div
      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-3xl min-w-[235px] max-w-[290px] shadow-xs ${
        isMine
          ? 'bg-[#9E3E58] text-white rounded-br-lg'
          : 'bg-white dark:bg-[#261D20] text-[#2B1F23] dark:text-[#F6ECEF] border border-[#F0DCE2] dark:border-[#3A2B30] rounded-bl-lg'
      }`}
    >
      <button
        type="button"
        onClick={(e) => void togglePlay(e)}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer ${
          isMine
            ? 'bg-white text-[#9E3E58]'
            : 'bg-[#9E3E58] text-white'
        }`}
      >
        {playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div
          className="flex items-center gap-[2.5px] h-7 cursor-pointer"
          role="slider"
          aria-label="Voice note waveform"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDur)}
          aria-valuenow={Math.round(currentTime)}
        >
          {bars.map((amp, idx) => {
            const barPos = (idx + 0.5) / bars.length;
            const active = barPos <= progress;
            return (
              <button
                key={idx}
                type="button"
                onClick={(e) => handleSeekBar(idx, bars.length, e)}
                style={{ height: `${Math.max(18, Math.min(100, amp))}%` }}
                aria-label={`Jump to ${Math.round(barPos * totalDur)} seconds`}
                className={`flex-1 min-w-[2px] max-w-[4px] rounded-full transition-colors cursor-pointer ${
                  isMine
                    ? active
                      ? 'bg-white'
                      : 'bg-white/40'
                    : active
                    ? 'bg-[#9E3E58] dark:bg-[#F4B6C7]'
                    : 'bg-[#E7CFD6] dark:bg-[#49363E]'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] tabular-nums leading-none">
          <span className={isMine ? 'text-white/85' : 'text-[#786269] dark:text-[#BBA4AC]'}>
            {formatDuration(displaySec)}
          </span>
          <button
            type="button"
            onClick={cycleRate}
            aria-label="Change playback speed"
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
              isMine
                ? 'bg-white/20 text-white hover:bg-white/30'
                : 'bg-[#FBEFF2] dark:bg-[#35252C] text-[#8F354E] dark:text-[#F2BAC9]'
            }`}
          >
            {rate}x
          </button>
        </div>
      </div>
    </div>
  );
}

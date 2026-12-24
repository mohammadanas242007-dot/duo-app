import { useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import { DUO_ASSETS } from '../lib/firebase';
import { formatDuration } from '../lib/imageUtils';
import { SafeImage } from './DuoIcons';

export function CallOverlay() {
  const { partner, role, room } = useAuth();
  const {
    callPhase,
    activeCall,
    localStream,
    remoteStream,
    muted,
    videoOff,
    facingMode,
    callSeconds,
    callNotice,
    clearNotice,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleVideo,
    switchCamera,
  } = useCall();

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, callPhase]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      if (remoteStream) {
        void remoteAudioRef.current.play().catch(() => undefined);
      }
    }
  }, [remoteStream, callPhase]);

  const rawPartnerName =
    room?.partnerName && room.partnerName.toLowerCase() !== 'my love'
      ? room.partnerName
      : 'My Favorite Person';
  const partnerName =
    activeCall?.callerId && activeCall.callerId !== partner?.uid && callPhase === 'incoming'
      ? activeCall.callerName
      : partner?.displayName || (role === 'owner' ? rawPartnerName : room?.ownerName || 'Anas');
  const partnerAvatar =
    partner?.photoUrl || (role === 'owner' ? DUO_ASSETS.avatarPartner : DUO_ASSETS.avatarAnas);

  const isVideo = activeCall?.type === 'video';
  const showVideoStage = isVideo && (callPhase === 'connected' || callPhase === 'connecting' || callPhase === 'calling');

  return (
    <>
      {/* Hidden audio element ensures voice plays reliably even in audio-only calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Brief floating notice toast (e.g. Call ended, Permission needed) */}
      {callPhase === 'idle' && callNotice && (
        <div className="fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[120] max-w-[calc(100vw-2rem)] flex items-center gap-2.5 rounded-full bg-[#2B1F23]/95 dark:bg-[#2F2127]/95 text-white px-5 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md animate-duo-fade-in">
          <span>{callNotice}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Dismiss"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Full-Screen Instagram-Style Call UI */}
      {callPhase !== 'idle' && activeCall && (
        <div className="fixed inset-0 z-[110] flex flex-col justify-between bg-[#1B1216] text-white overflow-hidden animate-duo-fade-in">
          {/* Ambient Backdrop */}
          <div className="pointer-events-none absolute inset-0">
            <SafeImage
              src={partnerAvatar}
              alt=""
              className="w-full h-full object-cover scale-125 blur-3xl opacity-35"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#1A1015]/70 via-[#1B1216]/55 to-[#140D11]/90" />
          </div>

          {/* Full-Bleed Remote Video Stage */}
          {showVideoStage && remoteStream && (
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                callPhase === 'connected' ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* Top Bar */}
          <div className="relative z-10 flex items-center justify-between px-5 pt-[max(1.5rem,env(safe-area-inset-top))] sm:pt-8">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-2 w-2 rounded-full bg-[#F4B6C7] animate-pulse" />
              <span className="text-xs font-medium tracking-wide text-white/85">
                {isVideo ? 'Video call' : 'Audio call'} · Encrypted
              </span>
            </div>
            {callPhase === 'connected' && (
              <span className="rounded-full bg-black/35 backdrop-blur-md px-3 py-1 text-xs font-semibold tabular-nums">
                {formatDuration(callSeconds)}
              </span>
            )}
          </div>

          {/* Center Avatar / Status (shown when incoming, calling, connecting, or audio-only) */}
          {(!isVideo || callPhase !== 'connected') && (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 text-center">
              <div className="relative">
                {(callPhase === 'incoming' || callPhase === 'calling') && (
                  <>
                    <span className="absolute -inset-4 rounded-full bg-[#EBA0B4]/20 animate-ping" />
                    <span className="absolute -inset-2 rounded-full ring-2 ring-[#F4B6C7]/45" />
                  </>
                )}
                <SafeImage
                  src={partnerAvatar}
                  alt={partnerName}
                  className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full object-cover ring-4 ring-white/25 shadow-2xl"
                />
              </div>
              <h2 className="mt-7 font-display text-4xl sm:text-5xl font-semibold tracking-tight">
                {partnerName}
              </h2>
              <p className="mt-2 text-sm text-white/80">
                {callPhase === 'incoming'
                  ? isVideo
                    ? 'Incoming video call…'
                    : 'Incoming audio call…'
                  : callPhase === 'calling'
                  ? 'Calling…'
                  : callPhase === 'connecting'
                  ? 'Connecting…'
                  : formatDuration(callSeconds)}
              </p>
            </div>
          )}

          {/* Self Preview PiP (Video Call) */}
          {showVideoStage && localStream && (
            <div className="fixed right-4 top-[max(4.75rem,calc(env(safe-area-inset-top)+3.5rem))] z-20 w-28 h-40 sm:w-36 sm:h-52 rounded-2xl overflow-hidden bg-black/60 ring-2 ring-white/30 shadow-2xl">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
                  videoOff ? 'opacity-0' : 'opacity-100'
                }`}
              />
              {videoOff && (
                <div className="absolute inset-0 flex items-center justify-center text-white/70">
                  <VideoOff className="w-6 h-6" />
                </div>
              )}
            </div>
          )}

          {/* Bottom Controls */}
          <div className="relative z-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-6 px-6 flex items-center justify-center gap-4 sm:gap-5">
            {callPhase === 'incoming' ? (
              <>
                <button
                  type="button"
                  onClick={() => void declineCall()}
                  aria-label="Decline call"
                  className="flex flex-col items-center gap-2 cursor-pointer group"
                >
                  <span className="w-16 h-16 rounded-full bg-[#D1435C] group-hover:bg-[#BA364E] flex items-center justify-center shadow-xl transition-transform active:scale-95">
                    <PhoneOff className="w-7 h-7" />
                  </span>
                  <span className="text-xs text-white/85">Decline</span>
                </button>
                <button
                  type="button"
                  onClick={() => void acceptCall()}
                  aria-label="Accept call"
                  className="flex flex-col items-center gap-2 cursor-pointer group"
                >
                  <span className="w-16 h-16 rounded-full bg-[#2E9E68] group-hover:bg-[#258557] flex items-center justify-center shadow-xl transition-transform active:scale-95">
                    {isVideo ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
                  </span>
                  <span className="text-xs text-white/85">Accept</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`w-14 h-14 rounded-full flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                    muted ? 'bg-white text-[#2B1F23]' : 'bg-white/18 hover:bg-white/28 text-white'
                  }`}
                >
                  {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                </button>

                {isVideo && (
                  <>
                    <button
                      type="button"
                      onClick={toggleVideo}
                      aria-label={videoOff ? 'Turn camera on' : 'Turn camera off'}
                      className={`w-14 h-14 rounded-full flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                        videoOff ? 'bg-white text-[#2B1F23]' : 'bg-white/18 hover:bg-white/28 text-white'
                      }`}
                    >
                      {videoOff ? <VideoOff className="w-6 h-6" /> : <Video className="w-6 h-6" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void switchCamera()}
                      aria-label="Switch camera"
                      className="w-14 h-14 rounded-full bg-white/18 hover:bg-white/28 text-white flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
                    >
                      <SwitchCamera className="w-6 h-6" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void endCall()}
                  aria-label="End call"
                  className="w-16 h-16 rounded-full bg-[#D1435C] hover:bg-[#BA364E] text-white flex items-center justify-center shadow-xl transition-transform active:scale-95 cursor-pointer"
                >
                  <PhoneOff className="w-7 h-7" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

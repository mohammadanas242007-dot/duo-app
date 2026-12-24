import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ImagePlus,
  RotateCcw,
  Send,
  SwitchCamera,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';

interface ChatCameraModalProps {
  open: boolean;
  onClose: () => void;
  onSendPhoto: (dataUrl: string, caption: string) => Promise<void>;
  onOpenGallery: () => void;
}

const MAX_DATA_URL_BYTES = 355_000;

function encodeCanvasUnderLimit(canvas: HTMLCanvasElement): string {
  let quality = 0.84;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > MAX_DATA_URL_BYTES && quality > 0.4) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length <= MAX_DATA_URL_BYTES) return dataUrl;

  const scale = Math.sqrt(MAX_DATA_URL_BYTES / dataUrl.length) * 0.92;
  const scaled = document.createElement('canvas');
  scaled.width = Math.max(320, Math.round(canvas.width * scale));
  scaled.height = Math.max(320, Math.round(canvas.height * scale));
  const ctx = scaled.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
  return scaled.toDataURL('image/jpeg', 0.72);
}

export function ChatCameraModal({
  open,
  onClose,
  onSendPhoto,
  onOpenGallery,
}: ChatCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashOn, setFlashOn] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (facing: 'user' | 'environment') => {
      stopStream();
      setCameraError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera is not supported in this browser. Pick a photo from your gallery instead.');
        return;
      }
      setStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facing,
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch {
        setCameraError('Please allow camera access in your browser to take a photo, or choose one from your gallery.');
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedUrl('');
      setCaption('');
      setCameraError('');
      return;
    }
    if (!capturedUrl) {
      void startCamera(facingMode);
    }
    return () => stopStream();
  }, [open, facingMode, capturedUrl, startCamera, stopStream]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const takeFrame = () => {
      const maxDim = 1080;
      const ratio = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(1, Math.round(video.videoWidth * ratio));
      const h = Math.max(1, Math.round(video.videoHeight * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Mirror front-camera captures so the photo matches the live preview
      if (facingMode === 'user') {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, w, h);

      const dataUrl = encodeCanvasUnderLimit(canvas);
      stopStream();
      setCapturedUrl(dataUrl);
      setFlashing(false);
    };

    if (flashOn) {
      setFlashing(true);
      window.setTimeout(takeFrame, 120);
    } else {
      takeFrame();
    }
  };

  const handleRetake = () => {
    setCapturedUrl('');
    setCaption('');
  };

  const handleFlip = () => {
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const handleSend = async () => {
    if (!capturedUrl || sending) return;
    setSending(true);
    try {
      await onSendPhoto(capturedUrl, caption.trim());
      onClose();
    } catch {
      setCameraError('Could not send this photo right now. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[105] bg-black text-white flex flex-col justify-between overflow-hidden animate-duo-fade-in">
      {/* Screen-flash overlay for soft selfie lighting */}
      {flashing && <div className="fixed inset-0 z-50 bg-white pointer-events-none" />}

      {/* Live Viewfinder / Captured Preview */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center bg-[#0E0A0C]">
        {capturedUrl ? (
          <img
            src={capturedUrl}
            alt="Captured preview"
            className="w-full h-full object-contain"
          />
        ) : cameraError ? (
          <div className="max-w-xs text-center px-6 space-y-4">
            <p className="text-sm text-white/85 leading-relaxed">{cameraError}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGallery();
              }}
              className="inline-flex items-center gap-2 rounded-full bg-[#9E3E58] hover:bg-[#883249] px-5 py-2.5 text-sm font-medium cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              Choose from gallery
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
              starting ? 'opacity-40' : 'opacity-100'
            } transition-opacity duration-200`}
          />
        )}

        {/* Top Bar */}
        <div className="absolute top-0 inset-x-0 flex items-center justify-between px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-8 bg-gradient-to-b from-black/65 to-transparent">
          <button
            type="button"
            onClick={capturedUrl ? handleRetake : onClose}
            aria-label={capturedUrl ? 'Retake photo' : 'Close camera'}
            className="w-11 h-11 rounded-full bg-black/35 backdrop-blur-md hover:bg-black/55 flex items-center justify-center cursor-pointer"
          >
            {capturedUrl ? <RotateCcw className="w-5 h-5" /> : <X className="w-5 h-5" />}
          </button>

          {!capturedUrl && !cameraError && (
            <button
              type="button"
              onClick={() => setFlashOn((f) => !f)}
              aria-label={flashOn ? 'Turn flash off' : 'Turn flash on'}
              className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors ${
                flashOn ? 'bg-[#F4B6C7] text-[#2B1F23]' : 'bg-black/35 hover:bg-black/55 text-white'
              }`}
            >
              {flashOn ? <Zap className="w-5 h-5" /> : <ZapOff className="w-5 h-5" />}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="shrink-0 bg-black px-5 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
        {capturedUrl ? (
          <div className="max-w-lg mx-auto flex items-center gap-2.5">
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={400}
              placeholder="Add a caption…"
              className="flex-1 min-w-0 h-11 rounded-full bg-white/14 border border-white/20 px-4 text-sm text-white placeholder:text-white/55 focus:outline-none focus:border-[#F4B6C7]"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={sending}
              aria-label="Send photo"
              className="h-11 px-5 rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? 'Sending…' : 'Send'}</span>
            </button>
          </div>
        ) : (
          <div className="max-w-sm mx-auto flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGallery();
              }}
              aria-label="Open gallery"
              className="w-12 h-12 rounded-2xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              <ImagePlus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleCapture}
              disabled={Boolean(cameraError) || starting}
              aria-label="Take photo"
              className="w-[74px] h-[74px] rounded-full p-1 ring-4 ring-white/85 disabled:opacity-40 transition-transform active:scale-90 cursor-pointer"
            >
              <span className="block w-full h-full rounded-full bg-white hover:bg-[#FCEEF2]" />
            </button>

            <button
              type="button"
              onClick={handleFlip}
              disabled={Boolean(cameraError)}
              aria-label="Switch camera"
              className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-40 flex items-center justify-center cursor-pointer"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

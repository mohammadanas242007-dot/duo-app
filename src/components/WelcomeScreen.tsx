import { useState } from 'react';
import { ArrowLeft, Lock, LogOut, Moon, RefreshCw, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DUO_ASSETS } from '../lib/firebase';
import { SafeImage } from './DuoIcons';

export function WelcomeScreen() {
  const {
    accessState,
    firebaseUser,
    theme,
    authBusy,
    authError,
    retryAuth,
    loginWithGoogle,
    logout,
    toggleTheme,
  } = useAuth();
  const [step, setStep] = useState<'welcome' | 'login'>('welcome');

  if (accessState === 'loading') {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[#FFFBF8] dark:bg-[#151012] px-6 text-center">
        <h1 className="font-display text-6xl font-semibold tracking-[0.18em] text-[#8F354E] dark:text-[#F0AEC0] animate-duo-breath">
          DUO
        </h1>
        <p className="mt-3 font-display italic text-lg text-[#786269] dark:text-[#C5AEB5]">
          A little world, made for two.
        </p>
        <p className="mt-4 text-sm font-bold tracking-[0.22em] text-[#B44D69] dark:text-[#F3B5C6] creator-glow">
          CREATED BY ANAS
        </p>
      </div>
    );
  }

  return (
    <div className="relative min-h-[100dvh] w-full overflow-hidden bg-[#FFFBF8] dark:bg-[#151012] text-[#2B1F23] dark:text-[#F8ECEF]">
      {/* Full-bleed romantic editorial backdrop */}
      <div className="absolute inset-0">
        <SafeImage
          src={DUO_ASSETS.welcomeHero}
          alt="Soft blush silk and cream roses bathed in morning light"
          className="h-full w-full object-cover object-center scale-[1.01]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#FFFBF8]/82 via-[#FDF3F5]/74 to-[#FFFBF8]/92 dark:from-[#151012]/86 dark:via-[#1B1316]/82 dark:to-[#151012]/94" />
      </div>

      {/* Subtle top action bar */}
      <div className="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <div className="w-11 h-11 flex items-center justify-start">
          {step === 'login' && accessState === 'signed_out' && (
            <button
              type="button"
              onClick={() => setStep('welcome')}
              aria-label="Back to welcome"
              className="w-11 h-11 rounded-full flex items-center justify-center bg-white/75 dark:bg-[#241B1E]/75 backdrop-blur-md border border-[#EED9E0] dark:border-[#3D2C32] text-[#6B3F4C] dark:text-[#E9CBD4] hover:bg-white dark:hover:bg-[#2D2226] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void toggleTheme()}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="w-11 h-11 rounded-full flex items-center justify-center bg-white/75 dark:bg-[#241B1E]/75 backdrop-blur-md border border-[#EED9E0] dark:border-[#3D2C32] text-[#6B3F4C] dark:text-[#E9CBD4] hover:bg-white dark:hover:bg-[#2D2226] transition-colors cursor-pointer"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
      </div>

      {/* Centered content kept cleanly visible without scrolling */}
      <main className="relative z-10 min-h-[calc(100dvh-88px)] flex flex-col items-center justify-center px-5 sm:px-6 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        {accessState === 'error' ? (
          <div className="w-full max-w-md rounded-3xl bg-white/88 dark:bg-[#20191C]/90 backdrop-blur-xl border border-[#F0DCE2] dark:border-[#3B2A30] p-8 sm:p-10 text-center shadow-[0_20px_60px_-24px_rgba(143,53,78,0.22)] animate-duo-float-in">
            <h1 className="font-display text-4xl font-semibold tracking-[0.14em] text-[#8F354E] dark:text-[#F0AEC0]">
              DUO
            </h1>
            <p className="mt-2 text-base font-bold tracking-[0.2em] text-[#A63F5B] dark:text-[#F5B9C9] creator-glow">
              CREATED BY ANAS
            </p>
            <h2 className="mt-6 text-lg font-semibold">Connection issue</h2>
            <p className="mt-2 text-sm text-[#6E565E] dark:text-[#C4AEB5] leading-relaxed break-words">
              {authError || 'Could not finish opening DUO right now. Please try again.'}
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => void retryAuth()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[#9E3E58] hover:bg-[#87324A] text-white px-6 py-3 text-sm font-medium transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Try again
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full border border-[#E5C6CF] dark:border-[#4B323B] text-[#8F354E] dark:text-[#F3B5C6] px-6 py-2.5 text-sm font-medium transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Switch account
              </button>
            </div>
          </div>
        ) : accessState === 'unauthorized' ? (
          <div className="w-full max-w-md rounded-3xl bg-white/88 dark:bg-[#20191C]/90 backdrop-blur-xl border border-[#F0DCE2] dark:border-[#3B2A30] p-8 sm:p-10 text-center shadow-[0_20px_60px_-24px_rgba(143,53,78,0.22)] animate-duo-float-in">
            <div className="mx-auto w-14 h-14 rounded-full bg-[#FBEFF2] dark:bg-[#312127] flex items-center justify-center text-[#9E3E58] dark:text-[#EBA0B4]">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="mt-5 font-display text-4xl font-semibold tracking-[0.14em] text-[#8F354E] dark:text-[#F0AEC0]">
              DUO
            </h1>
            <p className="mt-2 text-base font-bold tracking-[0.2em] text-[#A63F5B] dark:text-[#F5B9C9] creator-glow">
              CREATED BY ANAS
            </p>
            <h2 className="mt-6 text-lg font-semibold">Private sanctuary</h2>
            <p className="mt-2 text-sm text-[#6E565E] dark:text-[#C4AEB5] leading-relaxed">
              This space belongs exclusively to Anas and his partner. The account{' '}
              <span className="font-semibold text-[#2B1F23] dark:text-[#F8ECEF] break-all">
                {firebaseUser?.email || 'signed in'}
              </span>{' '}
              is not on the authorized list yet.
            </p>
            <p className="mt-3 text-xs text-[#846D74] dark:text-[#AD959D] leading-relaxed">
              If you are Anas, switch to <span className="font-medium">mohammadanas242007@gmail.com</span>. If you are his partner, ask Anas to add this email in <span className="font-medium">Settings → Partner Email</span>.
            </p>
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-7 w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[#9E3E58] hover:bg-[#87324A] text-white px-6 py-3 text-sm font-medium transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign out &amp; switch account
            </button>
          </div>
        ) : step === 'welcome' ? (
          <div className="w-full max-w-lg text-center animate-duo-float-in">
            <h1 className="font-display text-[clamp(4.2rem,14vw,7rem)] font-semibold leading-[0.95] tracking-[0.18em] text-[#7E2942] dark:text-[#F6C4D1] pl-[0.18em]">
              DUO
            </h1>

            <p className="mt-4 font-display italic text-[clamp(1.35rem,3.4vw,1.9rem)] text-[#593E47] dark:text-[#E5CFD6] leading-snug">
              A little world, made for two.
            </p>

            {/* Unmistakable Creator Signature directly below logo & tagline */}
            <p className="mt-5 font-display text-[clamp(1.35rem,3.6vw,2rem)] font-bold tracking-[0.22em] text-[#9B2F4D] dark:text-[#FFD6E1] creator-glow">
              CREATED BY ANAS
            </p>

            <div className="mt-10 flex flex-col items-center gap-4">
              <button
                type="button"
                onClick={() => setStep('login')}
                className="w-full max-w-[260px] min-h-[52px] rounded-full bg-[#9E3E58] hover:bg-[#883249] active:scale-[0.985] text-white px-8 py-3.5 text-sm font-semibold tracking-[0.06em] shadow-[0_14px_34px_-12px_rgba(158,62,88,0.52)] transition-all cursor-pointer"
              >
                Enter DUO
              </button>
              <p className="text-xs text-[#786269] dark:text-[#C2ABB2] tracking-wide">
                Private space · Authorized accounts only
              </p>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-md rounded-3xl bg-white/86 dark:bg-[#20191C]/88 backdrop-blur-xl border border-[#F0DCE2] dark:border-[#3A2B30] p-8 sm:p-10 text-center shadow-[0_24px_64px_-28px_rgba(143,53,78,0.24)] animate-duo-float-in">
            <h1 className="font-display text-6xl font-semibold leading-none tracking-[0.18em] text-[#7E2942] dark:text-[#F6C4D1] pl-[0.18em]">
              DUO
            </h1>
            <p className="mt-2.5 font-display italic text-lg text-[#593E47] dark:text-[#E5CFD6]">
              A little world, made for two.
            </p>

            {/* Unmistakable Creator Signature visible on Login screen too */}
            <p className="mt-4 font-display text-xl sm:text-2xl font-bold tracking-[0.2em] text-[#9B2F4D] dark:text-[#FFD6E1] creator-glow">
              CREATED BY ANAS
            </p>

            <div className="my-7 h-px w-full bg-[#EFE0E5] dark:bg-[#3A2B30]" />

            <p className="text-sm text-[#6E565E] dark:text-[#C4AEB5] leading-relaxed">
              Sign in with one of the two authorized Google accounts. Public registration is permanently closed.
            </p>

            {authError && (
              <p className="mt-4 rounded-2xl bg-[#FCECEE] dark:bg-[#3B1F27] px-4 py-2.5 text-xs text-[#8F283F] dark:text-[#F6A5B7]">
                {authError}
              </p>
            )}

            <button
              type="button"
              disabled={authBusy}
              onClick={() => void loginWithGoogle()}
              className="mt-6 w-full min-h-[52px] inline-flex items-center justify-center gap-3 rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-60 active:scale-[0.985] text-white px-6 py-3.5 text-sm font-semibold shadow-[0_14px_30px_-12px_rgba(158,62,88,0.48)] transition-all cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.18v2.73h5.51c-.24 1.27-.96 2.34-2.04 3.06v2.54h3.3c1.93-1.78 3.04-4.4 3.04-7.52 0-.6-.05-1.18-.15-1.74z"
                  fillOpacity="0.95"
                />
                <path
                  fill="#FFFFFF"
                  d="M12.17 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.54c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H3.06v2.62C4.74 19.72 8.19 22 12.17 22z"
                  fillOpacity="0.88"
                />
                <path
                  fill="#FFFFFF"
                  d="M6.47 13.77c-.2-.61-.32-1.26-.32-1.93s.12-1.32.32-1.93V7.29H3.06C2.38 8.64 2 10.17 2 11.84s.38 3.2 1.06 4.55l3.41-2.62z"
                  fillOpacity="0.8"
                />
                <path
                  fill="#FFFFFF"
                  d="M12.17 5.7c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.23 2.67 14.92 1.68 12.17 1.68 8.19 1.68 4.74 3.96 3.06 7.29l3.41 2.62c.8-2.41 3.05-4.21 5.7-4.21z"
                  fillOpacity="0.92"
                />
              </svg>
              {authBusy ? 'Signing in…' : 'Continue with Google'}
            </button>

            <p className="mt-5 text-[11px] text-[#846D74] dark:text-[#AD959D]">
              Enforced by backend authentication and database rules
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

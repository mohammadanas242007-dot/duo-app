import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Check, LogOut, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DUO_ASSETS, OWNER_EMAIL } from '../lib/firebase';
import { compressImageFile, getDaysTogether } from '../lib/imageUtils';
import type { ChatBackgroundId } from '../lib/types';
import { SafeImage } from './DuoIcons';

const CHAT_THEMES: Array<{ id: ChatBackgroundId; label: string; swatch: string }> = [
  { id: 'petals', label: 'Petals', swatch: 'linear-gradient(135deg, #FFFBF8, #F6DFE6)' },
  { id: 'blush', label: 'Soft Blush', swatch: 'linear-gradient(135deg, #FCEEF2, #F8E5EB)' },
  { id: 'linen', label: 'Warm Linen', swatch: 'linear-gradient(135deg, #FAF5EE, #EDE3D7)' },
  { id: 'ivory', label: 'Pure Ivory', swatch: 'linear-gradient(135deg, #FFFFFF, #F5F2F0)' },
  { id: 'midnight', label: 'Midnight Rose', swatch: 'linear-gradient(135deg, #2B1F27, #171116)' },
];

export function SettingsView() {
  const {
    me,
    role,
    duoConfig,
    room,
    theme,
    chatTextSize,
    chatEmojiSize,
    setThemeMode,
    setChatTextSize,
    setChatEmojiSize,
    updateProfile,
    updatePartnerEmail,
    updateChatBackground,
    updateAnniversaryDate,
    logout,
  } = useAuth();

  const [displayName, setDisplayName] = useState(me?.displayName || '');
  const [photoUrl, setPhotoUrl] = useState(me?.photoUrl || '');
  const [partnerEmail, setPartnerEmail] = useState(duoConfig?.partnerEmail || '');
  const [anniversary, setAnniversary] = useState(room?.anniversaryDate || '');

  useEffect(() => {
    if (me?.displayName) setDisplayName(me.displayName);
    if (me?.photoUrl) setPhotoUrl(me.photoUrl);
  }, [me?.displayName, me?.photoUrl]);

  useEffect(() => {
    if (duoConfig) setPartnerEmail(duoConfig.partnerEmail || '');
  }, [duoConfig]);

  useEffect(() => {
    if (room) setAnniversary(room.anniversaryDate || '');
  }, [room]);

  const [profileStatus, setProfileStatus] = useState('');
  const [partnerStatus, setPartnerStatus] = useState('');
  const [partnerError, setPartnerError] = useState('');
  const [savingPartner, setSavingPartner] = useState(false);
  const [dateStatus, setDateStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const daysTogether = room?.anniversaryDate ? getDaysTogether(room.anniversaryDate) : null;

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileStatus('');
    try {
      const compressed = await compressImageFile(file, 360, 180000, 0.82);
      setPhotoUrl(compressed);
    } catch (err) {
      setProfileStatus(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setProfileStatus('');
    try {
      await updateProfile(displayName || me?.displayName || 'Me', photoUrl || me?.photoUrl || '');
      setProfileStatus('Profile saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePartner = async (e: FormEvent, nextValue?: string) => {
    e.preventDefault();
    const targetEmail = typeof nextValue === 'string' ? nextValue : partnerEmail;
    setPartnerError('');
    setPartnerStatus('');
    setSavingPartner(true);
    try {
      await updatePartnerEmail(targetEmail);
      const clean = targetEmail.trim().toLowerCase();
      setPartnerEmail(clean);
      setPartnerStatus(
        clean
          ? `Saved! Only ${clean} and your account can enter DUO.`
          : 'Partner email removed. Only your account can enter DUO right now.'
      );
    } catch (err) {
      setPartnerError(err instanceof Error ? err.message : 'Could not update partner email.');
    } finally {
      setSavingPartner(false);
    }
  };

  const handleSaveDate = async (e: FormEvent) => {
    e.preventDefault();
    setDateStatus('');
    await updateAnniversaryDate(anniversary);
    setDateStatus('Date saved.');
  };

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden duo-scroll px-4 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] lg:pt-8 pb-6 sm:pb-8">
      <div className="max-w-2xl mx-auto space-y-8 pb-8">
        <div>
          <h1 className="font-display text-4xl font-semibold text-[#2B1F23] dark:text-[#F8ECEF]">
            Settings
          </h1>
          <p className="mt-1 text-sm text-[#786269] dark:text-[#BBA4AC]">
            Personalize your private space together.
          </p>
        </div>

        {/* Prominent Owner-Only Partner Email Access Card */}
        {role === 'owner' && (
          <section className="rounded-3xl bg-white dark:bg-[#20191C] border-2 border-[#EBCAD4] dark:border-[#533540] p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#9E3E58] dark:text-[#EBA0B4]" />
                <h2 className="font-display text-2xl font-semibold">Partner Email</h2>
              </div>
              {duoConfig?.partnerEmail && (
                <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#FBEFF2] dark:bg-[#312128] text-[#8F354E] dark:text-[#F2BAC9]">
                  Active
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm text-[#786269] dark:text-[#BBA4AC] leading-relaxed">
              Whichever Google email you save here is the <strong>only</strong> other account allowed into DUO alongside yours ({OWNER_EMAIL}). Swap it anytime for testing or her real email.
            </p>
            <p className="mt-2.5 text-xs text-[#6B545C] dark:text-[#C5AEB5]">
              Currently allowed:{' '}
              <strong className="text-[#2B1F23] dark:text-[#F8ECEF]">
                {duoConfig?.partnerEmail || 'None yet (only you can enter)'}
              </strong>
            </p>
            <form onSubmit={(e) => void handleSavePartner(e)} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="duo-partner-email" className="block text-xs font-medium text-[#786269] dark:text-[#BBA4AC] mb-1.5">
                  Partner Email
                </label>
                <input
                  id="duo-partner-email"
                  type="email"
                  value={partnerEmail}
                  onChange={(e) => setPartnerEmail(e.target.value)}
                  placeholder="Enter Google email (e.g. partner@gmail.com)"
                  className="w-full h-11 rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-sm focus:outline-none focus:border-[#B44D69]"
                />
              </div>
              {partnerError && (
                <p className="text-xs text-[#9E2A3F] dark:text-[#F49EB0]">{partnerError}</p>
              )}
              {partnerStatus && (
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F7D5D] dark:text-[#8CC69D]">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{partnerStatus}</span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={savingPartner}
                  className="min-h-[44px] rounded-full bg-[#9E3E58] hover:bg-[#883249] disabled:opacity-50 text-white px-6 py-2.5 text-sm font-medium transition-colors cursor-pointer"
                >
                  {savingPartner ? 'Saving…' : 'Save partner email'}
                </button>
                {duoConfig?.partnerEmail && (
                  <button
                    type="button"
                    disabled={savingPartner}
                    onClick={(e) => void handleSavePartner(e, '')}
                    className="min-h-[44px] rounded-full border border-[#EEDCE2] dark:border-[#3D2D33] hover:bg-[#FAF3F5] dark:hover:bg-[#2A2024] text-[#786269] dark:text-[#C5AEB5] px-5 py-2.5 text-sm font-medium transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {/* Profile Section */}
        <section className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-6">
          <h2 className="font-display text-2xl font-semibold">Your Profile</h2>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 space-y-5">
            <div className="flex items-center gap-4">
              <div className="relative">
                <SafeImage
                  src={photoUrl || me?.photoUrl || (role === 'owner' ? DUO_ASSETS.avatarAnas : DUO_ASSETS.avatarPartner)}
                  alt="Your profile picture"
                  className="w-20 h-20 rounded-full object-cover ring-2 ring-[#F2DAE2] dark:ring-[#463139]"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleAvatarChange(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Upload new profile photo"
                  className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-[#9E3E58] hover:bg-[#883249] text-white flex items-center justify-center shadow-sm cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-[#786269] dark:text-[#BBA4AC]">
                  Upload a photo or pick a classic avatar
                </p>
                <div className="flex items-center gap-2">
                  {[DUO_ASSETS.avatarAnas, DUO_ASSETS.avatarPartner].map((preset, idx) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPhotoUrl(preset)}
                      className="w-10 h-10 rounded-full overflow-hidden ring-2 ring-transparent hover:ring-[#B44D69] transition-all cursor-pointer"
                      aria-label={`Select preset avatar ${idx + 1}`}
                    >
                      <SafeImage src={preset} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="duo-display-name" className="block text-xs font-medium text-[#786269] dark:text-[#BBA4AC] mb-1.5">
                Display name
              </label>
              <input
                id="duo-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={40}
                placeholder="Your name"
                className="w-full h-11 rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-sm focus:outline-none focus:border-[#B44D69]"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-full bg-[#9E3E58] hover:bg-[#883249] text-white px-6 py-2.5 text-sm font-medium transition-colors cursor-pointer"
              >
                Save profile
              </button>
              {profileStatus && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#4F7D5D] dark:text-[#8CC69D]">
                  <Check className="w-3.5 h-3.5" />
                  {profileStatus}
                </span>
              )}
            </div>
          </form>
        </section>



        {/* Anniversary / Together Since */}
        <section className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-6">
          <h2 className="font-display text-2xl font-semibold">Our Story Date</h2>
          <p className="mt-1 text-sm text-[#786269] dark:text-[#BBA4AC]">
            {daysTogether !== null
              ? `${daysTogether} ${daysTogether === 1 ? 'day' : 'days'} together in your little world.`
              : 'Add the date your story began.'}
          </p>
          <form onSubmit={(e) => void handleSaveDate(e)} className="mt-4 flex flex-wrap items-center gap-3">
            <input
              type="date"
              value={anniversary}
              onChange={(e) => setAnniversary(e.target.value)}
              className="h-11 rounded-2xl bg-[#FAF4F6] dark:bg-[#2A2024] border border-[#EEDCE2] dark:border-[#3D2D33] px-4 text-sm focus:outline-none focus:border-[#B44D69]"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-full bg-[#FBEFF2] dark:bg-[#312228] hover:bg-[#F3DAE1] dark:hover:bg-[#3E2B33] text-[#8F354E] dark:text-[#F4C2CF] px-5 py-2 text-sm font-medium transition-colors cursor-pointer"
            >
              Save date
            </button>
            {dateStatus && (
              <span className="text-xs text-[#4F7D5D] dark:text-[#8CC69D]">{dateStatus}</span>
            )}
          </form>
        </section>

        {/* Appearance & Chat Background */}
        <section className="rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-6 space-y-6">
          <div>
            <h2 className="font-display text-2xl font-semibold">Appearance</h2>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void setThemeMode('light')}
                className={`min-h-[48px] rounded-2xl border flex items-center justify-center gap-2 text-sm font-medium transition-all cursor-pointer ${
                  theme === 'light'
                    ? 'border-[#B44D69] bg-[#FBEFF2] text-[#8F354E]'
                    : 'border-[#EEDCE2] dark:border-[#3A2B31] text-[#6E565E] dark:text-[#BFA8AF]'
                }`}
              >
                <Sun className="w-4 h-4" />
                Light mode
              </button>
              <button
                type="button"
                onClick={() => void setThemeMode('dark')}
                className={`min-h-[48px] rounded-2xl border flex items-center justify-center gap-2 text-sm font-medium transition-all cursor-pointer ${
                  theme === 'dark'
                    ? 'border-[#EBA0B4] bg-[#34232A] text-[#F8D0DC]'
                    : 'border-[#EEDCE2] dark:border-[#3A2B31] text-[#6E565E] dark:text-[#BFA8AF]'
                }`}
              >
                <Moon className="w-4 h-4" />
                Dark mode
              </button>
            </div>
          </div>

          <div className="h-px bg-[#F0E1E6] dark:bg-[#33262B]" />

          <div>
            <h3 className="font-display text-xl font-semibold">Chat Background</h3>
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {CHAT_THEMES.map((t) => {
                const active = (room?.chatBackground || 'petals') === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void updateChatBackground(t.id)}
                    className={`rounded-2xl p-2 border text-center transition-all cursor-pointer ${
                      active
                        ? 'border-[#9E3E58] ring-2 ring-[#EBBBC8] dark:ring-[#7D3A4D]'
                        : 'border-[#EEDCE2] dark:border-[#3A2B31] hover:border-[#CFA2B0]'
                    }`}
                  >
                    <div
                      className="h-12 w-full rounded-xl mb-2 border border-black/5"
                      style={{ background: t.swatch }}
                    />
                    <span className="text-xs font-medium">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="h-px bg-[#F0E1E6] dark:bg-[#33262B]" />

          {/* Text & Emoji Size */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xl font-semibold">Text &amp; Emoji Size</h3>
              <button
                type="button"
                onClick={() => {
                  setChatTextSize(15);
                  setChatEmojiSize(32);
                }}
                className="text-xs font-medium text-[#8F354E] dark:text-[#F0AEC0] hover:underline cursor-pointer"
              >
                Reset
              </button>
            </div>

            {/* Live Preview */}
            <div className="rounded-2xl bg-[#FAF4F6] dark:bg-[#281E22] border border-[#EEDCE2] dark:border-[#3A2B31] p-4 space-y-2.5">
              <div className="flex justify-start">
                <div
                  className="px-4 py-2 rounded-3xl rounded-bl-lg bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#3A2B30] text-[#2B1F23] dark:text-[#F6ECEF] leading-relaxed shadow-xs"
                  style={{ fontSize: `${chatTextSize}px` }}
                >
                  Thinking of you today
                </div>
              </div>
              <div className="flex justify-end">
                <div
                  className="px-4 py-2 rounded-3xl rounded-br-lg bg-[#9E3E58] text-white leading-relaxed shadow-xs"
                  style={{ fontSize: `${chatTextSize}px` }}
                >
                  Same here, always
                </div>
              </div>
              <div className="flex justify-end pt-0.5 leading-none select-none">
                <span style={{ fontSize: `${chatEmojiSize}px` }}>🥹💗✨</span>
              </div>
            </div>

            {/* Text Size Slider */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#6B545C] dark:text-[#C5AEB5]">Message text size</span>
                <span className="tabular-nums font-semibold text-[#8F354E] dark:text-[#F2BAC9]">
                  {chatTextSize}px
                </span>
              </div>
              <input
                type="range"
                min={12}
                max={22}
                step={1}
                value={chatTextSize}
                onChange={(e) => setChatTextSize(Number(e.target.value))}
                aria-label="Message text size"
                className="w-full accent-[#9E3E58] cursor-pointer"
              />
              <div className="flex items-center gap-2">
                {([
                  { label: 'Small', val: 13 },
                  { label: 'Default', val: 15 },
                  { label: 'Large', val: 18 },
                  { label: 'XL', val: 21 },
                ] as const).map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setChatTextSize(p.val)}
                    className={`flex-1 py-1.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      chatTextSize === p.val
                        ? 'bg-[#9E3E58] text-white'
                        : 'bg-[#FAF4F6] dark:bg-[#2A2024] text-[#6B545C] dark:text-[#C5AEB5] hover:bg-[#F3E2E7] dark:hover:bg-[#35262C]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Emoji Size Slider */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#6B545C] dark:text-[#C5AEB5]">Emoji size</span>
                <span className="tabular-nums font-semibold text-[#8F354E] dark:text-[#F2BAC9]">
                  {chatEmojiSize}px
                </span>
              </div>
              <input
                type="range"
                min={22}
                max={52}
                step={1}
                value={chatEmojiSize}
                onChange={(e) => setChatEmojiSize(Number(e.target.value))}
                aria-label="Emoji size"
                className="w-full accent-[#9E3E58] cursor-pointer"
              />
              <div className="flex items-center gap-2">
                {([
                  { label: 'Normal', val: 24 },
                  { label: 'Big', val: 32 },
                  { label: 'Bigger', val: 40 },
                  { label: 'Huge', val: 48 },
                ] as const).map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setChatEmojiSize(p.val)}
                    className={`flex-1 py-1.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      chatEmojiSize === p.val
                        ? 'bg-[#9E3E58] text-white'
                        : 'bg-[#FAF4F6] dark:bg-[#2A2024] text-[#6B545C] dark:text-[#C5AEB5] hover:bg-[#F3E2E7] dark:hover:bg-[#35262C]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Sign out */}
        <section className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-3xl bg-white dark:bg-[#20191C] border border-[#F0DCE2] dark:border-[#36282E] p-6 text-center sm:text-left">
          <div>
            <p className="font-display text-xl font-semibold tracking-wide text-[#8F354E] dark:text-[#F0AEC0]">
              DUO — Created by Anas
            </p>
            <p className="text-xs text-[#786269] dark:text-[#BBA4AC]">
              A little world, made for two.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full border border-[#E5C6CF] dark:border-[#4B323B] hover:bg-[#FCECEE] dark:hover:bg-[#382128] text-[#8F354E] dark:text-[#F3B5C6] px-6 py-2.5 text-sm font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Log out
          </button>
        </section>
      </div>
    </div>
  );
}

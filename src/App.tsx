import { useState } from 'react';
import {
  Camera,
  MessageCircleHeart,
  Moon,
  Music2,
  Settings,
  Sun,
} from 'lucide-react';
import { CallOverlay } from './components/CallOverlay';
import { ChatView } from './components/ChatView';
import { SafeImage } from './components/DuoIcons';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MemoriesView } from './components/MemoriesView';
import { MiniPlayer } from './components/MiniPlayer';
import { MusicView } from './components/MusicView';
import { SettingsView } from './components/SettingsView';
import { WelcomeScreen } from './components/WelcomeScreen';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CallProvider } from './context/CallContext';
import { MusicProvider } from './context/MusicContext';
import { DUO_ASSETS } from './lib/firebase';
import { getDaysTogether } from './lib/imageUtils';
import type { AppTab } from './lib/types';

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof MessageCircleHeart }> = [
  { id: 'chat', label: 'Chat', icon: MessageCircleHeart },
  { id: 'music', label: 'Music', icon: Music2 },
  { id: 'memories', label: 'Memories', icon: Camera },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function DuoShell() {
  const { accessState, me, role, room, theme, toggleTheme } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>('chat');

  if (accessState !== 'authorized') {
    return <WelcomeScreen />;
  }

  const daysTogether = room?.anniversaryDate ? getDaysTogether(room.anniversaryDate) : null;

  return (
    <div className="h-[100dvh] w-full flex flex-col lg:flex-row overflow-hidden bg-[#FFFBF8] dark:bg-[#151012] text-[#2B1F23] dark:text-[#F6ECEF]">
      {/* Desktop Sidebar Navigation */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[240px] shrink-0 bg-white dark:bg-[#1B1417] border-r border-[#F0E1E6] dark:border-[#302429] p-5 justify-between">
        <div>
          <div className="px-2 pt-1 pb-6">
            <h1 className="font-display text-4xl font-semibold tracking-[0.16em] text-[#7E2942] dark:text-[#F5C0CE] leading-none">
              DUO
            </h1>
            <p className="mt-1.5 text-[11px] font-bold tracking-[0.16em] text-[#A43E5A] dark:text-[#F0AEC0]">
              CREATED BY ANAS
            </p>
            {daysTogether !== null && (
              <p className="mt-3 text-xs text-[#846D74] dark:text-[#B59DA5] tabular-nums">
                Day {daysTogether} together
              </p>
            )}
          </div>

          <nav className="space-y-1.5" aria-label="Primary">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#FBEFF2] dark:bg-[#2F2026] text-[#8F354E] dark:text-[#F6C4D1]'
                      : 'text-[#6D555D] dark:text-[#BEA7AF] hover:bg-[#FAF3F5] dark:hover:bg-[#241B1F]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-[#F0E1E6] dark:border-[#302429] space-y-3">
          <div className="flex items-center gap-3 px-1">
            <SafeImage
              src={me?.photoUrl || (role === 'owner' ? DUO_ASSETS.avatarAnas : DUO_ASSETS.avatarPartner)}
              alt={me?.displayName || 'Me'}
              className="w-9 h-9 rounded-full object-cover ring-2 ring-[#F2DAE2] dark:ring-[#433037]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{me?.displayName || (role === 'owner' ? 'Anas' : 'Partner')}</p>
              <p className="text-[11px] text-[#846D74] dark:text-[#B59DA5]">Authorized</p>
            </div>
            <button
              type="button"
              onClick={() => void toggleTheme()}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="w-9 h-9 rounded-full hover:bg-[#FBEFF2] dark:hover:bg-[#2F2026] flex items-center justify-center text-[#78535F] dark:text-[#DEC2CA] cursor-pointer shrink-0"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-x-hidden">
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'chat' && <ChatView onOpenMusic={() => setActiveTab('music')} />}
          <div
            className={
              activeTab === 'music'
                ? 'h-full'
                : 'fixed -left-[9999px] top-0 w-[320px] h-[240px] opacity-0 pointer-events-none overflow-hidden'
            }
            aria-hidden={activeTab !== 'music'}
          >
            <MusicView onSharedToChat={() => setActiveTab('chat')} />
          </div>
          {activeTab === 'memories' && <MemoriesView />}
          {activeTab === 'settings' && <SettingsView />}
        </main>

        {/* Persistent Mini-Player when away from Music Room */}
        {activeTab !== 'music' && <MiniPlayer onOpenMusic={() => setActiveTab('music')} />}

        {/* Mobile Bottom Tab Bar (Thumb Zone) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden shrink-0 bg-white/95 dark:bg-[#1B1417]/95 backdrop-blur-md border-t border-[#F0E1E6] dark:border-[#302429] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
        >
          <div className="grid grid-cols-4 h-16">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer ${
                    active
                      ? 'text-[#9E3E58] dark:text-[#F4B6C7]'
                      : 'text-[#846D74] dark:text-[#AC969E]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] font-medium leading-none">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
      <CallOverlay />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MusicProvider>
          <CallProvider>
            <DuoShell />
          </CallProvider>
        </MusicProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

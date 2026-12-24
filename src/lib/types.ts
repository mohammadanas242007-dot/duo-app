import type { Timestamp } from 'firebase/firestore';

export type ChatBackgroundId = 'petals' | 'blush' | 'linen' | 'ivory' | 'midnight';
export type UserRole = 'owner' | 'partner';
export type ThemeMode = 'light' | 'dark';
export type AppTab = 'chat' | 'music' | 'memories' | 'settings';

export interface DuoConfig {
  ownerEmail: string;
  partnerEmail: string;
  updatedAt: Timestamp | null;
}

export interface DuoRoomShared {
  ownerUid: string;
  partnerUid: string;
  ownerName: string;
  partnerName: string;
  chatBackground: ChatBackgroundId;
  anniversaryDate: string;
  updatedAt: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoUrl: string;
  role: UserRole;
  theme: ThemeMode;
  online: boolean;
  typing: boolean;
  lastSeen: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SongRef {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  duration: number;
  streamUrl: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  type: 'text' | 'sticker' | 'photo' | 'song' | 'voice' | 'gif';
  text: string;
  sticker: string;
  photoId: string;
  voiceId?: string;
  voiceDuration?: number;
  songRef?: SongRef;
  reactions: Record<string, string>;
  readBy: string[];
  createdAt: Timestamp | null;
}

export interface MemoryItem {
  id: string;
  ownerId: string;
  title: string;
  caption: string;
  memoryDate: string;
  favorite: boolean;
  imageData: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MusicState {
  trackId: string;
  title: string;
  artist: string;
  artwork: string;
  duration: number;
  streamUrl: string;
  isPlaying: boolean;
  positionSec: number;
  positionUpdatedAtMs: number;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface MusicTrackEntry {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  artwork: string;
  duration: number;
  streamUrl: string;
  addedBy: string;
  order?: number;
  createdAt: Timestamp | null;
}

export interface MusicPlaylist {
  id: string;
  name: string;
  description: string;
  coverArt: string;
  createdBy: string;
  trackCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'active' | 'ended' | 'declined' | 'missed';

export interface CallSession {
  id: string;
  callerId: string;
  callerName: string;
  type: CallType;
  status: CallStatus;
  offer: string;
  answer?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

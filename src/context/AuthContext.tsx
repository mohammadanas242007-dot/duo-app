import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  limit,
} from 'firebase/firestore';
import {
  auth,
  db,
  DUO_ASSETS,
  googleProvider,
  handleFirestoreError,
  OperationType,
  OWNER_EMAIL,
} from '../lib/firebase';
import type {
  ChatBackgroundId,
  DuoConfig,
  DuoRoomShared,
  ThemeMode,
  UserProfile,
  UserRole,
} from '../lib/types';

export type AccessState = 'loading' | 'signed_out' | 'authorized' | 'unauthorized' | 'error';

interface AuthContextValue {
  firebaseUser: User | null;
  accessState: AccessState;
  role: UserRole | null;
  me: UserProfile | null;
  partner: UserProfile | null;
  duoConfig: DuoConfig | null;
  room: DuoRoomShared | null;
  theme: ThemeMode;
  chatTextSize: number;
  chatEmojiSize: number;
  authBusy: boolean;
  authError: string;
  retryAuth: () => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setChatTextSize: (size: number) => void;
  setChatEmojiSize: (size: number) => void;
  updateProfile: (displayName: string, photoUrl: string) => Promise<void>;
  updatePartnerEmail: (email: string) => Promise<void>;
  updateChatBackground: (bg: ChatBackgroundId) => Promise<void>;
  updateAnniversaryDate: (dateStr: string) => Promise<void>;
  setTyping: (typing: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('duo_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage issues
  }
  return 'light';
}

function getSavedNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= min && raw <= max) return Math.round(raw);
  } catch {
    // Ignore storage issues
  }
  return fallback;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [accessState, setAccessState] = useState<AccessState>('loading');
  const [role, setRole] = useState<UserRole | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [duoConfig, setDuoConfig] = useState<DuoConfig | null>(null);
  const [room, setRoom] = useState<DuoRoomShared | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [chatTextSize, setChatTextSizeState] = useState<number>(() =>
    getSavedNumber('duo_text_size', 15, 12, 22)
  );
  const [chatEmojiSize, setChatEmojiSizeState] = useState<number>(() =>
    getSavedNumber('duo_emoji_size', 32, 22, 52)
  );
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const lastTypingRef = useRef<boolean>(false);

  const setChatTextSize = useCallback((size: number) => {
    const clamped = Math.max(12, Math.min(22, Math.round(size)));
    setChatTextSizeState(clamped);
    try {
      localStorage.setItem('duo_text_size', String(clamped));
    } catch {
      // Ignore storage issues
    }
  }, []);

  const setChatEmojiSize = useCallback((size: number) => {
    const clamped = Math.max(22, Math.min(52, Math.round(size)));
    setChatEmojiSizeState(clamped);
    try {
      localStorage.setItem('duo_emoji_size', String(clamped));
    } catch {
      // Ignore storage issues
    }
  }, []);

  // Sync Tailwind dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('duo_theme', theme);
    } catch {
      // Ignore storage issues
    }
  }, [theme]);

  const verifyUserAccess = useCallback(async (user: User | null, isCancelled?: () => boolean) => {
    setFirebaseUser(user);
    setAuthError('');

    if (!user) {
      if (!isCancelled?.()) {
        setAccessState('signed_out');
        setRole(null);
        setProfiles([]);
        setDuoConfig(null);
        setRoom(null);
      }
      return;
    }

    if (!isCancelled?.()) {
      setAccessState('loading');
    }

    const email = (user.email || user.providerData?.[0]?.email || '').toLowerCase().trim();
    const isOwnerEmail = email === OWNER_EMAIL;
    let currentStep = 'auth_token';

    try {
      // Reuse valid cached ID token without forcing a failing network roundtrip when offline
      try {
        await user.getIdToken(false);
      } catch {
        // Proceed and let Firestore use its active session token / cached state
      }

      if (isOwnerEmail && !user.emailVerified) {
        if (!isCancelled?.()) {
          setAuthError('Your Google email is not marked as verified yet. Please verify your email and try again.');
          setAccessState('error');
        }
        return;
      }

      if (isOwnerEmail && user.emailVerified) {
        // Initialize owner allowlist & shared room documents if missing
        currentStep = 'duo_config';
        const configRef = doc(db, 'duo_config', 'settings');
        const configSnap = await getDoc(configRef);
        if (!configSnap.exists()) {
          await setDoc(configRef, {
            ownerEmail: OWNER_EMAIL,
            partnerEmail: '',
            updatedAt: serverTimestamp(),
          });
        }

        currentStep = 'duo_room';
        const roomRef = doc(db, 'duo_room', 'shared');
        const roomSnap = await getDoc(roomRef);
        if (!roomSnap.exists()) {
          await setDoc(roomRef, {
            ownerUid: user.uid,
            partnerUid: '',
            ownerName: 'Anas',
            partnerName: 'My Favorite Person',
            chatBackground: 'petals',
            anniversaryDate: '',
            updatedAt: serverTimestamp(),
          });
        }

        currentStep = 'user_profile';
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);
        const initialTheme = getInitialTheme();
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: (user.displayName?.split(' ')[0] || 'Anas').slice(0, 40),
            photoUrl: user.photoURL || DUO_ASSETS.avatarAnas,
            role: 'owner',
            theme: initialTheme,
            online: true,
            typing: false,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(userRef, {
            online: true,
            typing: false,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const existingTheme = userSnap.data()?.theme;
          if (existingTheme === 'dark' || existingTheme === 'light') {
            setTheme(existingTheme);
          }
        }

        if (!isCancelled?.()) {
          setRole('owner');
          setAccessState('authorized');
        }
      } else {
        // Probe shared room: Firestore rules allow ONLY the exact configured verified partner email
        currentStep = 'partner_room_check';
        const roomRef = doc(db, 'duo_room', 'shared');
        const roomSnap = await getDoc(roomRef);

        currentStep = 'partner_profile';
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);
        const initialTheme = getInitialTheme();
        const partnerDisplayName = (user.displayName?.split(' ')[0] || 'My Favorite Person').slice(0, 40);

        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: partnerDisplayName,
            photoUrl: user.photoURL || DUO_ASSETS.avatarPartner,
            role: 'partner',
            theme: initialTheme,
            online: true,
            typing: false,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(userRef, {
            online: true,
            typing: false,
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const existingTheme = userSnap.data()?.theme;
          if (existingTheme === 'dark' || existingTheme === 'light') {
            setTheme(existingTheme);
          }
        }

        if (roomSnap.exists() && roomSnap.data()?.partnerUid !== user.uid) {
          await updateDoc(roomRef, {
            partnerUid: user.uid,
            partnerName: partnerDisplayName,
            updatedAt: serverTimestamp(),
          });
        }

        if (!isCancelled?.()) {
          setRole('partner');
          setAccessState('authorized');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      const isPermissionDenied =
        lower.includes('permission') || msg.includes('PERMISSION_DENIED');
      const isOfflineOrNetwork =
        lower.includes('offline') ||
        lower.includes('network') ||
        lower.includes('unavailable') ||
        lower.includes('failed to fetch');

      if (isOfflineOrNetwork) {
        if (!isCancelled?.()) {
          setRole(null);
          setAuthError('You appear to be offline or the connection paused. Check your internet and tap Try again.');
          setAccessState('error');
        }
      } else if (isOwnerEmail) {
        console.error(`DUO owner setup error at [${currentStep}]:`, err);
        if (!isCancelled?.()) {
          setRole(null);
          setAuthError(`Could not open your private database at step "${currentStep}". (${msg})`);
          setAccessState('error');
        }
      } else if (isPermissionDenied) {
        // Expected backend enforcement when an unauthorized third account tries to enter
        if (!isCancelled?.()) {
          setRole(null);
          setAccessState('unauthorized');
        }
      } else {
        console.error(`DUO connection error at [${currentStep}]:`, err);
        if (!isCancelled?.()) {
          setRole(null);
          setAuthError('Could not connect to DUO right now. Please try again.');
          setAccessState('error');
        }
      }
    }
  }, []);

  // Verify authorization strictly against Firestore rules on auth change & auto-retry when back online
  useEffect(() => {
    let cancelled = false;

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      void verifyUserAccess(user, () => cancelled);
    });

    const handleOnline = () => {
      if (auth.currentUser) {
        void verifyUserAccess(auth.currentUser, () => cancelled);
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      unsubscribe();
    };
  }, [verifyUserAccess]);

  const retryAuth = useCallback(async () => {
    await verifyUserAccess(auth.currentUser);
  }, [verifyUserAccess]);

  // Subscribe to authorized couple profiles, room metadata, and owner allowlist
  useEffect(() => {
    if (accessState !== 'authorized' || !firebaseUser) return;

    const uid = firebaseUser.uid;
    const unsubs: Array<() => void> = [];

    const usersQuery = query(collection(db, 'users'), limit(4));
    unsubs.push(
      onSnapshot(
        usersQuery,
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as UserProfile);
          setProfiles(rows);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'users');
        }
      )
    );

    const roomRef = doc(db, 'duo_room', 'shared');
    unsubs.push(
      onSnapshot(
        roomRef,
        (snap) => {
          if (snap.exists()) {
            setRoom(snap.data() as DuoRoomShared);
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, 'duo_room/shared');
        }
      )
    );

    if (role === 'owner') {
      const configRef = doc(db, 'duo_config', 'settings');
      unsubs.push(
        onSnapshot(
          configRef,
          (snap) => {
            if (snap.exists()) {
              setDuoConfig(snap.data() as DuoConfig);
            }
          },
          (error) => {
            handleFirestoreError(error, OperationType.GET, 'duo_config/settings');
          }
        )
      );
    }

    // Track real online/offline state across visibility changes & unload
    const markPresence = (online: boolean) => {
      const ref = doc(db, 'users', uid);
      updateDoc(ref, {
        online,
        typing: online ? lastTypingRef.current : false,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Ignore transient offline error during unload
      });
    };

    const handleVisibility = () => {
      markPresence(document.visibilityState === 'visible');
    };
    const handleUnload = () => {
      markPresence(false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
      unsubs.forEach((u) => u());
    };
  }, [accessState, firebaseUser, role]);

  const loginWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('');
      } else {
        setAuthError('Sign-in could not be completed. Please allow popups and try again.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (firebaseUser && accessState === 'authorized') {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          online: false,
          typing: false,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
      await signOut(auth);
    } catch (err) {
      console.error('Logout error:', err);
    }
  }, [firebaseUser, accessState]);

  const setThemeMode = useCallback(
    async (mode: ThemeMode) => {
      setTheme(mode);
      if (!firebaseUser || accessState !== 'authorized') return;
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          theme: mode,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      }
    },
    [firebaseUser, accessState]
  );

  const toggleTheme = useCallback(async () => {
    await setThemeMode(theme === 'light' ? 'dark' : 'light');
  }, [theme, setThemeMode]);

  const updateProfile = useCallback(
    async (displayName: string, photoUrl: string) => {
      if (!firebaseUser || accessState !== 'authorized') return;
      const cleanName = displayName.trim().slice(0, 40) || (role === 'owner' ? 'Anas' : 'My Favorite Person');
      const cleanPhoto = photoUrl.slice(0, 250000);
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          displayName: cleanName,
          photoUrl: cleanPhoto,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const roomRef = doc(db, 'duo_room', 'shared');
        if (role === 'owner') {
          await updateDoc(roomRef, {
            ownerUid: firebaseUser.uid,
            ownerName: cleanName,
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(roomRef, {
            partnerUid: firebaseUser.uid,
            partnerName: cleanName,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      }
    },
    [firebaseUser, accessState, role]
  );

  const updatePartnerEmail = useCallback(
    async (rawEmail: string) => {
      if (!firebaseUser || role !== 'owner') {
        throw new Error('Only the owner account can manage partner access.');
      }
      const email = rawEmail.trim().toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Please enter a valid Google email address.');
      }
      if (email === OWNER_EMAIL) {
        throw new Error("Your partner's email must be different from your own email.");
      }
      try {
        await updateDoc(doc(db, 'duo_config', 'settings'), {
          partnerEmail: email,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'duo_config/settings');
      }
    },
    [firebaseUser, role]
  );

  const updateChatBackground = useCallback(
    async (bg: ChatBackgroundId) => {
      if (!firebaseUser || accessState !== 'authorized') return;
      try {
        await updateDoc(doc(db, 'duo_room', 'shared'), {
          chatBackground: bg,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'duo_room/shared');
      }
    },
    [firebaseUser, accessState]
  );

  const updateAnniversaryDate = useCallback(
    async (dateStr: string) => {
      if (!firebaseUser || accessState !== 'authorized') return;
      const clean = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : '';
      try {
        await updateDoc(doc(db, 'duo_room', 'shared'), {
          anniversaryDate: clean,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'duo_room/shared');
      }
    },
    [firebaseUser, accessState]
  );

  const setTyping = useCallback(
    async (typing: boolean) => {
      if (!firebaseUser || accessState !== 'authorized') return;
      if (lastTypingRef.current === typing) return;
      lastTypingRef.current = typing;
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          online: true,
          typing,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking typing indicator
      }
    },
    [firebaseUser, accessState]
  );

  const me = useMemo(
    () => profiles.find((p) => p.uid === firebaseUser?.uid) ?? null,
    [profiles, firebaseUser]
  );
  const partner = useMemo(() => {
    const others = profiles.filter((p) => p.uid !== firebaseUser?.uid);
    if (others.length === 0) return null;
    if (role === 'owner' && room?.partnerUid) {
      const matched = others.find((p) => p.uid === room.partnerUid);
      if (matched) return matched;
    }
    if (role === 'partner' && room?.ownerUid) {
      const matched = others.find((p) => p.uid === room.ownerUid);
      if (matched) return matched;
    }
    return others[0];
  }, [profiles, firebaseUser, role, room?.partnerUid, room?.ownerUid]);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      accessState,
      role,
      me,
      partner,
      duoConfig,
      room,
      theme,
      chatTextSize,
      chatEmojiSize,
      authBusy,
      authError,
      retryAuth,
      loginWithGoogle,
      logout,
      toggleTheme,
      setThemeMode,
      setChatTextSize,
      setChatEmojiSize,
      updateProfile,
      updatePartnerEmail,
      updateChatBackground,
      updateAnniversaryDate,
      setTyping,
    }),
    [
      firebaseUser,
      accessState,
      role,
      me,
      partner,
      duoConfig,
      room,
      theme,
      chatTextSize,
      chatEmojiSize,
      authBusy,
      authError,
      retryAuth,
      loginWithGoogle,
      logout,
      toggleTheme,
      setThemeMode,
      setChatTextSize,
      setChatEmojiSize,
      updateProfile,
      updatePartnerEmail,
      updateChatBackground,
      updateAnniversaryDate,
      setTyping,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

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
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  dispatchWebhookEvent,
  fetchExternalTaskFeed,
  type ImportedTaskCandidate,
} from './sync';
import {
  ALLOWED_WEBHOOK_EVENTS,
  clampNumber,
  computeNextStreak,
  DEFAULT_DESK_SETTINGS,
  getEffectiveStreak,
  getLocalDateKey,
  makeSafeId,
  SCHEMA_LIMITS,
  type ChimeTone,
  type DeskSettings,
  type FocusSession,
  type TaskItem,
  type TaskSource,
  type ThemePreference,
  type ToastMessage,
  type WebhookEventName,
} from './types';

const GUEST_STORAGE_KEY = 'stilldesk_guest_v1';
const THEME_STORAGE_KEY = 'stilldesk_theme';

interface GuestSnapshot {
  settings: DeskSettings;
  tasks: TaskItem[];
  sessions: FocusSession[];
}

function loadGuestSnapshot(): GuestSnapshot {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) {
      return { settings: { ...DEFAULT_DESK_SETTINGS }, tasks: [], sessions: [] };
    }
    const parsed = JSON.parse(raw) as Partial<GuestSnapshot>;
    const merged: DeskSettings = {
      ...DEFAULT_DESK_SETTINGS,
      ...(parsed.settings || {}),
      webhookEvents: Array.isArray(parsed.settings?.webhookEvents)
        ? parsed.settings.webhookEvents.filter((ev): ev is WebhookEventName =>
            ALLOWED_WEBHOOK_EVENTS.includes(ev as WebhookEventName),
          )
        : DEFAULT_DESK_SETTINGS.webhookEvents,
    };
    const tasks = Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 100) : [];
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions.slice(0, 200) : [];
    return { settings: merged, tasks, sessions };
  } catch {
    return { settings: { ...DEFAULT_DESK_SETTINGS }, tasks: [], sessions: [] };
  }
}

function saveGuestSnapshot(snapshot: GuestSnapshot): void {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors
  }
}

function toMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

function sanitizeProfileFromDoc(data: Record<string, unknown>): DeskSettings {
  const tone = data.chimeTone;
  const theme = data.theme;
  const events = Array.isArray(data.webhookEvents)
    ? data.webhookEvents
        .filter((e): e is WebhookEventName =>
          typeof e === 'string' && ALLOWED_WEBHOOK_EVENTS.includes(e as WebhookEventName),
        )
        .slice(0, SCHEMA_LIMITS.WEBHOOK_EVENTS_MAX)
    : DEFAULT_DESK_SETTINGS.webhookEvents;

  return {
    focusMinutes: clampNumber(Number(data.focusMinutes), 1, 120, 25),
    shortBreakMinutes: clampNumber(Number(data.shortBreakMinutes), 1, 60, 5),
    longBreakMinutes: clampNumber(Number(data.longBreakMinutes), 1, 60, 15),
    longBreakInterval: clampNumber(Number(data.longBreakInterval), 2, 10, 4),
    dailyGoal: clampNumber(Number(data.dailyGoal), 1, 24, 8),
    autoStartBreaks: Boolean(data.autoStartBreaks),
    autoStartFocus: Boolean(data.autoStartFocus),
    chimeEnabled: data.chimeEnabled !== undefined ? Boolean(data.chimeEnabled) : true,
    chimeTone: (tone === 'bowl' || tone === 'bell' || tone === 'marimba' ? tone : 'bowl') as ChimeTone,
    chimeVolume: clampNumber(Number(data.chimeVolume), 0, 1, 0.65),
    ambientAutoPlay: Boolean(data.ambientAutoPlay),
    ambientRain: clampNumber(Number(data.ambientRain), 0, 1, 0.35),
    ambientBrown: clampNumber(Number(data.ambientBrown), 0, 1, 0.25),
    ambientWind: clampNumber(Number(data.ambientWind), 0, 1, 0.15),
    theme: (theme === 'light' || theme === 'dark' || theme === 'system' ? theme : 'system') as ThemePreference,
    scratchpad: typeof data.scratchpad === 'string' ? data.scratchpad.slice(0, SCHEMA_LIMITS.SCRATCHPAD_MAX) : '',
    currentStreak: clampNumber(Number(data.currentStreak), 0, 10000, 0),
    bestStreak: clampNumber(Number(data.bestStreak), 0, 10000, 0),
    lastCompletedDate:
      typeof data.lastCompletedDate === 'string' &&
      SCHEMA_LIMITS.DATE_KEY_OR_EMPTY_PATTERN.test(data.lastCompletedDate)
        ? data.lastCompletedDate
        : '',
    webhookUrl: typeof data.webhookUrl === 'string' ? data.webhookUrl.slice(0, SCHEMA_LIMITS.URL_MAX) : '',
    webhookEnabled: Boolean(data.webhookEnabled),
    webhookEvents: events,
    feedUrl: typeof data.feedUrl === 'string' ? data.feedUrl.slice(0, SCHEMA_LIMITS.URL_MAX) : '',
    lastSyncedAt:
      typeof data.lastSyncedAt === 'string' ? data.lastSyncedAt.slice(0, SCHEMA_LIMITS.LAST_SYNCED_MAX) : '',
    guestMigrated: Boolean(data.guestMigrated),
  };
}

function buildFirestoreProfilePayload(uid: string, settings: DeskSettings) {
  return {
    ownerId: uid,
    focusMinutes: clampNumber(Math.round(settings.focusMinutes), 1, 120, 25),
    shortBreakMinutes: clampNumber(Math.round(settings.shortBreakMinutes), 1, 60, 5),
    longBreakMinutes: clampNumber(Math.round(settings.longBreakMinutes), 1, 60, 15),
    longBreakInterval: clampNumber(Math.round(settings.longBreakInterval), 2, 10, 4),
    dailyGoal: clampNumber(Math.round(settings.dailyGoal), 1, 24, 8),
    autoStartBreaks: Boolean(settings.autoStartBreaks),
    autoStartFocus: Boolean(settings.autoStartFocus),
    chimeEnabled: Boolean(settings.chimeEnabled),
    chimeTone: settings.chimeTone,
    chimeVolume: clampNumber(settings.chimeVolume, 0, 1, 0.65),
    ambientAutoPlay: Boolean(settings.ambientAutoPlay),
    ambientRain: clampNumber(settings.ambientRain, 0, 1, 0.35),
    ambientBrown: clampNumber(settings.ambientBrown, 0, 1, 0.25),
    ambientWind: clampNumber(settings.ambientWind, 0, 1, 0.15),
    theme: settings.theme,
    scratchpad: settings.scratchpad.slice(0, SCHEMA_LIMITS.SCRATCHPAD_MAX),
    currentStreak: clampNumber(Math.round(settings.currentStreak), 0, 10000, 0),
    bestStreak: clampNumber(Math.round(settings.bestStreak), 0, 10000, 0),
    lastCompletedDate: SCHEMA_LIMITS.DATE_KEY_OR_EMPTY_PATTERN.test(settings.lastCompletedDate)
      ? settings.lastCompletedDate
      : '',
    webhookUrl:
      settings.webhookUrl && SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(settings.webhookUrl.trim())
        ? settings.webhookUrl.trim().slice(0, SCHEMA_LIMITS.URL_MAX)
        : '',
    webhookEnabled: Boolean(settings.webhookEnabled),
    webhookEvents: settings.webhookEvents
      .filter((e): e is WebhookEventName => ALLOWED_WEBHOOK_EVENTS.includes(e))
      .slice(0, SCHEMA_LIMITS.WEBHOOK_EVENTS_MAX),
    feedUrl:
      settings.feedUrl && SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(settings.feedUrl.trim())
        ? settings.feedUrl.trim().slice(0, SCHEMA_LIMITS.URL_MAX)
        : '',
    lastSyncedAt: settings.lastSyncedAt.slice(0, SCHEMA_LIMITS.LAST_SYNCED_MAX),
    guestMigrated: Boolean(settings.guestMigrated),
  };
}

export interface DeskContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  authBusy: boolean;
  settings: DeskSettings;
  tasks: TaskItem[];
  sessions: FocusSession[];
  activeTaskId: string | null;
  activeTask: TaskItem | null;
  setActiveTaskId: (id: string | null) => void;
  scratchpadDraft: string;
  scratchpadStatus: 'idle' | 'saving' | 'saved';
  setScratchpadDraft: (value: string) => void;
  flushScratchpad: () => Promise<void>;
  effectiveStreak: number;
  todaySessions: FocusSession[];
  todayFocusMinutes: number;
  resolvedTheme: 'light' | 'dark';
  hasPendingGuestMigration: boolean;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
  handleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  migrateGuestData: () => Promise<void>;
  dismissGuestMigration: () => Promise<void>;
  updateCoreSettings: (
    patch: Partial<
      Pick<
        DeskSettings,
        | 'focusMinutes'
        | 'shortBreakMinutes'
        | 'longBreakMinutes'
        | 'longBreakInterval'
        | 'dailyGoal'
        | 'autoStartBreaks'
        | 'autoStartFocus'
        | 'chimeEnabled'
        | 'chimeTone'
        | 'chimeVolume'
        | 'ambientAutoPlay'
        | 'ambientRain'
        | 'ambientBrown'
        | 'ambientWind'
        | 'theme'
      >
    >,
  ) => Promise<void>;
  updateTheme: (theme: ThemePreference) => Promise<void>;
  updateDailyGoal: (goal: number) => Promise<void>;
  updateIntegrations: (
    patch: Partial<
      Pick<DeskSettings, 'webhookUrl' | 'webhookEnabled' | 'webhookEvents' | 'feedUrl'>
    >,
  ) => Promise<void>;
  addTask: (title: string, estimatedPomodoros: number, source?: TaskSource, externalId?: string) => Promise<TaskItem | null>;
  toggleTaskCompleted: (taskId: string) => Promise<void>;
  editTask: (taskId: string, title: string, estimatedPomodoros: number) => Promise<void>;
  incrementTaskPomodoro: (taskId: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  recordFocusSession: (durationMinutes: number, taskId: string | null) => Promise<void>;
  importTaskCandidates: (candidates: ImportedTaskCandidate[], source: TaskSource) => Promise<{ added: number; updated: number }>;
  syncFromFeed: () => Promise<{ ok: boolean; message: string }>;
  clearLocalGuestData: () => void;
}

const DeskContext = createContext<DeskContextValue | null>(null);

export function DeskProvider({ children }: { children: ReactNode }) {
  const initialGuest = useMemo(() => loadGuestSnapshot(), []);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const [settings, setSettings] = useState<DeskSettings>(initialGuest.settings);
  const [tasks, setTasks] = useState<TaskItem[]>(initialGuest.tasks);
  const [sessions, setSessions] = useState<FocusSession[]>(initialGuest.sessions);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(() => {
    const firstOpen = initialGuest.tasks.find((t) => !t.completed);
    return firstOpen?.id ?? null;
  });

  const [scratchpadDraft, setScratchpadDraftState] = useState(initialGuest.settings.scratchpad);
  const [scratchpadStatus, setScratchpadStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  const [hasPendingGuestMigration, setHasPendingGuestMigration] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const userRef = useRef(user);
  userRef.current = user;
  const scratchpadTimerRef = useRef<number | null>(null);
  const lastSavedScratchpadRef = useRef(initialGuest.settings.scratchpad);
  const profileDocReadyRef = useRef(false);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'neutral') => {
    const id = makeSafeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Track OS color scheme changes for `system` theme preference
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    settings.theme === 'dark' || (settings.theme === 'system' && systemPrefersDark)
      ? 'dark'
      : 'light';

  // Apply Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, settings.theme);
    } catch {
      // Ignore storage error
    }
  }, [resolvedTheme, settings.theme]);

  // Persist guest snapshot whenever signed out
  useEffect(() => {
    if (!authReady || user) return;
    saveGuestSnapshot({ settings, tasks, sessions });
  }, [authReady, user, settings, tasks, sessions]);

  // Keep activeTaskId pointing to an existing task when tasks load/change
  useEffect(() => {
    if (activeTaskId && !tasks.some((t) => t.id === activeTaskId)) {
      const nextOpen = tasks.find((t) => !t.completed);
      setActiveTaskId(nextOpen?.id ?? null);
    } else if (!activeTaskId && tasks.length > 0) {
      const nextOpen = tasks.find((t) => !t.completed);
      if (nextOpen) setActiveTaskId(nextOpen.id);
    }
  }, [tasks, activeTaskId]);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        profileDocReadyRef.current = false;
        setHasPendingGuestMigration(false);
        const guest = loadGuestSnapshot();
        setSettings(guest.settings);
        setTasks(guest.tasks);
        setSessions(guest.sessions);
        setScratchpadDraftState(guest.settings.scratchpad);
        lastSavedScratchpadRef.current = guest.settings.scratchpad;
        setDataLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  // Cloud Firestore live sync when authenticated
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    let cancelled = false;
    let unsubProfile: (() => void) | undefined;
    let unsubTasks: (() => void) | undefined;
    let unsubSessions: (() => void) | undefined;

    setDataLoading(true);
    profileDocReadyRef.current = false;

    const userDocRef = doc(db, 'users', uid);
    const bootstrap = async () => {
      try {
        const snap = await getDoc(userDocRef);
        if (cancelled) return;
        if (!snap.exists()) {
          // Initialize clean profile doc honoring current theme choice
          const storedTheme = (() => {
            try {
              const t = localStorage.getItem(THEME_STORAGE_KEY);
              return t === 'light' || t === 'dark' || t === 'system' ? t : 'system';
            } catch {
              return 'system';
            }
          })();
          const fresh: DeskSettings = {
            ...DEFAULT_DESK_SETTINGS,
            theme: storedTheme,
            guestMigrated: false,
          };
          await setDoc(userDocRef, {
            ...buildFirestoreProfilePayload(uid, fresh),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        profileDocReadyRef.current = true;
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
        }
        return;
      }

      if (cancelled) return;

      unsubProfile = onSnapshot(
        userDocRef,
        (snap) => {
          if (!snap.exists()) return;
          const next = sanitizeProfileFromDoc(snap.data() as Record<string, unknown>);
          setSettings(next);
          // Only sync scratchpad draft from remote if user has no unsaved local edit
          if (scratchpadTimerRef.current === null) {
            setScratchpadDraftState(next.scratchpad);
            lastSavedScratchpadRef.current = next.scratchpad;
          }
          const guest = loadGuestSnapshot();
          const hasGuestStuff =
            guest.tasks.length > 0 ||
            guest.sessions.length > 0 ||
            guest.settings.scratchpad.trim().length > 0;
          setHasPendingGuestMigration(hasGuestStuff && !next.guestMigrated);
          setDataLoading(false);
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `users/${uid}`);
        },
      );

      const tasksCol = collection(db, 'users', uid, 'tasks');
      const tasksQuery = query(tasksCol, where('ownerId', '==', uid), limit(100));
      unsubTasks = onSnapshot(
        tasksQuery,
        (snap) => {
          const items: TaskItem[] = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                ownerId: String(data.ownerId || uid),
                title: String(data.title || ''),
                completed: Boolean(data.completed),
                completedPomodoros: Number(data.completedPomodoros || 0),
                estimatedPomodoros: Math.max(1, Number(data.estimatedPomodoros || 1)),
                source: (data.source === 'feed' || data.source === 'import' ? data.source : 'local') as TaskSource,
                externalId: String(data.externalId || ''),
                createdAtMs: toMs(data.createdAt),
                updatedAtMs: toMs(data.updatedAt),
              };
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          setTasks(items);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `users/${uid}/tasks`);
        },
      );

      const sessionsCol = collection(db, 'users', uid, 'sessions');
      const sessionsQuery = query(sessionsCol, where('ownerId', '==', uid), limit(200));
      unsubSessions = onSnapshot(
        sessionsQuery,
        (snap) => {
          const items: FocusSession[] = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                ownerId: String(data.ownerId || uid),
                taskId: String(data.taskId || ''),
                taskTitle: String(data.taskTitle || ''),
                mode: 'focus' as const,
                durationMinutes: Number(data.durationMinutes || 25),
                dateKey: String(data.dateKey || getLocalDateKey()),
                completedAtMs: toMs(data.completedAt),
              };
            })
            .sort((a, b) => b.completedAtMs - a.completedAtMs);
          setSessions(items);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `users/${uid}/sessions`);
        },
      );
    };

    void bootstrap();

    return () => {
      cancelled = true;
      unsubProfile?.();
      unsubTasks?.();
      unsubSessions?.();
    };
  }, [authReady, uid]);

  // Helper to fire configured outbound webhooks quietly
  const maybeEmitWebhook = useCallback(
    (event: WebhookEventName, data: Record<string, unknown>) => {
      const current = settingsRef.current;
      if (!current.webhookEnabled || !current.webhookUrl) return;
      if (!current.webhookEvents.includes(event)) return;
      void dispatchWebhookEvent(current.webhookUrl, event, data).then((res) => {
        if (!res.ok) {
          pushToast(`Webhook delivery failed: ${res.error || 'Unknown error'}`, 'error');
        }
      });
    },
    [pushToast],
  );

  // Scratchpad save logic (debounced >= 1.5s + flush on blur)
  const commitScratchpad = useCallback(async (text: string) => {
    const trimmed = text.slice(0, SCHEMA_LIMITS.SCRATCHPAD_MAX);
    if (trimmed === lastSavedScratchpadRef.current) {
      setScratchpadStatus('saved');
      return;
    }
    setScratchpadStatus('saving');
    const activeUser = userRef.current;
    if (activeUser && profileDocReadyRef.current) {
      const ref = doc(db, 'users', activeUser.uid);
      try {
        await updateDoc(ref, {
          scratchpad: trimmed,
          updatedAt: serverTimestamp(),
        });
        lastSavedScratchpadRef.current = trimmed;
        setScratchpadStatus('saved');
      } catch (err) {
        setScratchpadStatus('idle');
        handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
      }
    } else {
      lastSavedScratchpadRef.current = trimmed;
      setSettings((prev) => ({ ...prev, scratchpad: trimmed }));
      setScratchpadStatus('saved');
    }
  }, []);

  const setScratchpadDraft = useCallback(
    (value: string) => {
      const bounded = value.slice(0, SCHEMA_LIMITS.SCRATCHPAD_MAX);
      setScratchpadDraftState(bounded);
      setScratchpadStatus('saving');
      if (scratchpadTimerRef.current !== null) {
        window.clearTimeout(scratchpadTimerRef.current);
      }
      scratchpadTimerRef.current = window.setTimeout(() => {
        scratchpadTimerRef.current = null;
        void commitScratchpad(bounded);
      }, 1500);
    },
    [commitScratchpad],
  );

  const flushScratchpad = useCallback(async () => {
    if (scratchpadTimerRef.current !== null) {
      window.clearTimeout(scratchpadTimerRef.current);
      scratchpadTimerRef.current = null;
    }
    await commitScratchpad(scratchpadDraft);
  }, [commitScratchpad, scratchpadDraft]);

  // Auth actions
  const handleSignIn = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      pushToast('Signed in — syncing your study desk', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      pushToast('Sign-in did not complete. Please allow popups and try again.', 'error');
    } finally {
      setAuthBusy(false);
    }
  }, [pushToast]);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      pushToast('Signed out — local desk active');
    } catch {
      pushToast('Unable to sign out right now.', 'error');
    } finally {
      setAuthBusy(false);
    }
  }, [pushToast]);

  // One-click guest data migration
  const migrateGuestData = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser || !profileDocReadyRef.current) return;
    const guest = loadGuestSnapshot();
    const userId = activeUser.uid;
    try {
      const batch = writeBatch(db);
      const tasksToMove = guest.tasks.slice(0, 30);
      for (const t of tasksToMove) {
        const taskId = makeSafeId('task');
        batch.set(doc(db, 'users', userId, 'tasks', taskId), {
          ownerId: userId,
          title: t.title.slice(0, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled task',
          completed: Boolean(t.completed),
          completedPomodoros: clampNumber(Math.round(t.completedPomodoros), 0, 500, 0),
          estimatedPomodoros: clampNumber(Math.round(t.estimatedPomodoros), 1, 50, 1),
          source: t.source,
          externalId: (t.externalId || '').slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const sessionsToMove = guest.sessions.slice(0, 30);
      for (const s of sessionsToMove) {
        const sid = makeSafeId('sess');
        batch.set(doc(db, 'users', userId, 'sessions', sid), {
          ownerId: userId,
          taskId: (s.taskId || '').slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX),
          taskTitle: (s.taskTitle || '').slice(0, SCHEMA_LIMITS.TITLE_MAX),
          mode: 'focus',
          durationMinutes: clampNumber(Math.round(s.durationMinutes), 1, 120, 25),
          dateKey: SCHEMA_LIMITS.DATE_KEY_PATTERN.test(s.dateKey) ? s.dateKey : getLocalDateKey(),
          completedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'users', userId), {
        guestMigrated: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      if (guest.settings.scratchpad.trim() && !settingsRef.current.scratchpad.trim()) {
        await updateDoc(doc(db, 'users', userId), {
          scratchpad: guest.settings.scratchpad.slice(0, SCHEMA_LIMITS.SCRATCHPAD_MAX),
          updatedAt: serverTimestamp(),
        });
      }

      localStorage.removeItem(GUEST_STORAGE_KEY);
      setHasPendingGuestMigration(false);
      pushToast(`Imported ${tasksToMove.length} tasks and ${sessionsToMove.length} sessions`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${userId}`);
    }
  }, [pushToast]);

  const dismissGuestMigration = useCallback(async () => {
    const activeUser = userRef.current;
    setHasPendingGuestMigration(false);
    if (!activeUser || !profileDocReadyRef.current) return;
    try {
      await updateDoc(doc(db, 'users', activeUser.uid), {
        guestMigrated: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
    }
  }, []);

  // Core settings update (exact key allowlist matching firestore.rules)
  const updateCoreSettings: DeskContextValue['updateCoreSettings'] = useCallback(
    async (patch) => {
      const sanitized: Partial<DeskSettings> = {};
      if (patch.focusMinutes !== undefined)
        sanitized.focusMinutes = clampNumber(Math.round(patch.focusMinutes), 1, 120, 25);
      if (patch.shortBreakMinutes !== undefined)
        sanitized.shortBreakMinutes = clampNumber(Math.round(patch.shortBreakMinutes), 1, 60, 5);
      if (patch.longBreakMinutes !== undefined)
        sanitized.longBreakMinutes = clampNumber(Math.round(patch.longBreakMinutes), 1, 60, 15);
      if (patch.longBreakInterval !== undefined)
        sanitized.longBreakInterval = clampNumber(Math.round(patch.longBreakInterval), 2, 10, 4);
      if (patch.dailyGoal !== undefined)
        sanitized.dailyGoal = clampNumber(Math.round(patch.dailyGoal), 1, 24, 8);
      if (patch.autoStartBreaks !== undefined) sanitized.autoStartBreaks = Boolean(patch.autoStartBreaks);
      if (patch.autoStartFocus !== undefined) sanitized.autoStartFocus = Boolean(patch.autoStartFocus);
      if (patch.chimeEnabled !== undefined) sanitized.chimeEnabled = Boolean(patch.chimeEnabled);
      if (patch.chimeTone !== undefined) sanitized.chimeTone = patch.chimeTone;
      if (patch.chimeVolume !== undefined)
        sanitized.chimeVolume = clampNumber(patch.chimeVolume, 0, 1, 0.65);
      if (patch.ambientAutoPlay !== undefined) sanitized.ambientAutoPlay = Boolean(patch.ambientAutoPlay);
      if (patch.ambientRain !== undefined)
        sanitized.ambientRain = clampNumber(patch.ambientRain, 0, 1, 0.35);
      if (patch.ambientBrown !== undefined)
        sanitized.ambientBrown = clampNumber(patch.ambientBrown, 0, 1, 0.25);
      if (patch.ambientWind !== undefined)
        sanitized.ambientWind = clampNumber(patch.ambientWind, 0, 1, 0.15);
      if (patch.theme !== undefined) sanitized.theme = patch.theme;

      setSettings((prev) => ({ ...prev, ...sanitized }));
      const activeUser = userRef.current;
      if (activeUser && profileDocReadyRef.current) {
        try {
          await updateDoc(doc(db, 'users', activeUser.uid), {
            ...sanitized,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
        }
      }
    },
    [],
  );

  const updateTheme = useCallback(
    async (theme: ThemePreference) => {
      setSettings((prev) => ({ ...prev, theme }));
      const activeUser = userRef.current;
      if (activeUser && profileDocReadyRef.current) {
        try {
          await updateDoc(doc(db, 'users', activeUser.uid), {
            theme,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
        }
      }
    },
    [],
  );

  const updateDailyGoal = useCallback(async (goal: number) => {
    const safeGoal = clampNumber(Math.round(goal), 1, 24, 8);
    setSettings((prev) => ({ ...prev, dailyGoal: safeGoal }));
    const activeUser = userRef.current;
    if (activeUser && profileDocReadyRef.current) {
      try {
        await updateDoc(doc(db, 'users', activeUser.uid), {
          dailyGoal: safeGoal,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
      }
    }
  }, []);

  const updateIntegrations: DeskContextValue['updateIntegrations'] = useCallback(async (patch) => {
    const sanitized: Record<string, unknown> = {};
    if (patch.webhookUrl !== undefined) {
      const trimmed = patch.webhookUrl.trim().slice(0, SCHEMA_LIMITS.URL_MAX);
      sanitized.webhookUrl = trimmed && SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(trimmed) ? trimmed : '';
    }
    if (patch.webhookEnabled !== undefined) {
      sanitized.webhookEnabled = Boolean(patch.webhookEnabled);
    }
    if (patch.webhookEvents !== undefined) {
      sanitized.webhookEvents = patch.webhookEvents
        .filter((e): e is WebhookEventName => ALLOWED_WEBHOOK_EVENTS.includes(e))
        .slice(0, SCHEMA_LIMITS.WEBHOOK_EVENTS_MAX);
    }
    if (patch.feedUrl !== undefined) {
      const trimmed = patch.feedUrl.trim().slice(0, SCHEMA_LIMITS.URL_MAX);
      sanitized.feedUrl = trimmed && SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(trimmed) ? trimmed : '';
    }
    setSettings((prev) => ({ ...prev, ...(sanitized as Partial<DeskSettings>) }));
    const activeUser = userRef.current;
    if (activeUser && profileDocReadyRef.current) {
      try {
        await updateDoc(doc(db, 'users', activeUser.uid), {
          ...sanitized,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
      }
    }
  }, []);

  // Task CRUD
  const addTask = useCallback(
    async (
      rawTitle: string,
      estimatedPomodoros: number,
      source: TaskSource = 'local',
      externalId = '',
    ): Promise<TaskItem | null> => {
      const title = rawTitle.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX);
      if (!title) return null;
      const safeEst = clampNumber(Math.round(estimatedPomodoros), 1, 50, 1);
      const safeExt = externalId.slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX);
      const id = makeSafeId('task');
      const now = Date.now();
      const activeUser = userRef.current;

      const nextTask: TaskItem = {
        id,
        ownerId: activeUser?.uid || 'guest',
        title,
        completed: false,
        completedPomodoros: 0,
        estimatedPomodoros: safeEst,
        source,
        externalId: safeExt,
        createdAtMs: now,
        updatedAtMs: now,
      };

      if (activeUser && profileDocReadyRef.current) {
        try {
          await setDoc(doc(db, 'users', activeUser.uid, 'tasks', id), {
            ownerId: activeUser.uid,
            title,
            completed: false,
            completedPomodoros: 0,
            estimatedPomodoros: safeEst,
            source,
            externalId: safeExt,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${activeUser.uid}/tasks/${id}`);
        }
      } else {
        setTasks((prev) => [nextTask, ...prev]);
      }

      if (!activeTaskId) {
        setActiveTaskId(id);
      }

      maybeEmitWebhook('task.created', {
        id,
        externalId: safeExt || undefined,
        title,
        estimatedPomodoros: safeEst,
        source,
      });

      return nextTask;
    },
    [activeTaskId, maybeEmitWebhook],
  );

  const toggleTaskCompleted = useCallback(
    async (taskId: string) => {
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;
      const nextCompleted = !target.completed;
      const activeUser = userRef.current;

      if (activeUser && profileDocReadyRef.current) {
        try {
          await updateDoc(doc(db, 'users', activeUser.uid, 'tasks', taskId), {
            completed: nextCompleted,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}/tasks/${taskId}`);
        }
      } else {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, completed: nextCompleted, updatedAtMs: Date.now() } : t,
          ),
        );
      }

      if (nextCompleted) {
        maybeEmitWebhook('task.completed', {
          id: target.id,
          externalId: target.externalId || undefined,
          title: target.title,
          completedPomodoros: target.completedPomodoros,
          estimatedPomodoros: target.estimatedPomodoros,
        });
      } else {
        maybeEmitWebhook('task.updated', {
          id: target.id,
          externalId: target.externalId || undefined,
          title: target.title,
          completed: false,
          completedPomodoros: target.completedPomodoros,
          estimatedPomodoros: target.estimatedPomodoros,
        });
      }
    },
    [maybeEmitWebhook],
  );

  const editTask = useCallback(
    async (taskId: string, rawTitle: string, estimatedPomodoros: number) => {
      const title = rawTitle.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX);
      if (!title) return;
      const safeEst = clampNumber(Math.round(estimatedPomodoros), 1, 50, 1);
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;
      const activeUser = userRef.current;

      if (activeUser && profileDocReadyRef.current) {
        try {
          await updateDoc(doc(db, 'users', activeUser.uid, 'tasks', taskId), {
            title,
            estimatedPomodoros: safeEst,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}/tasks/${taskId}`);
        }
      } else {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? { ...t, title, estimatedPomodoros: safeEst, updatedAtMs: Date.now() }
              : t,
          ),
        );
      }

      maybeEmitWebhook('task.updated', {
        id: target.id,
        externalId: target.externalId || undefined,
        title,
        completed: target.completed,
        completedPomodoros: target.completedPomodoros,
        estimatedPomodoros: safeEst,
      });
    },
    [maybeEmitWebhook],
  );

  const incrementTaskPomodoro = useCallback(async (taskId: string) => {
    const target = tasksRef.current.find((t) => t.id === taskId);
    if (!target) return;
    const nextCount = clampNumber(target.completedPomodoros + 1, 0, SCHEMA_LIMITS.COMPLETED_POMO_MAX, 1);
    const activeUser = userRef.current;

    if (activeUser && profileDocReadyRef.current) {
      try {
        await updateDoc(doc(db, 'users', activeUser.uid, 'tasks', taskId), {
          completedPomodoros: nextCount,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}/tasks/${taskId}`);
      }
    } else {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, completedPomodoros: nextCount, updatedAtMs: Date.now() } : t,
        ),
      );
    }
    pushToast(`Logged +1 pomodoro on “${target.title}”`, 'success');
  }, [pushToast]);

  const deleteTask = useCallback(async (taskId: string) => {
    const activeUser = userRef.current;
    if (activeUser && profileDocReadyRef.current) {
      try {
        await deleteDoc(doc(db, 'users', activeUser.uid, 'tasks', taskId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${activeUser.uid}/tasks/${taskId}`);
      }
    } else {
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    }
  }, []);

  // Session completion: log session + increment task + update streak atomically
  const recordFocusSession = useCallback(
    async (durationMinutes: number, taskId: string | null) => {
      const safeDuration = clampNumber(Math.round(durationMinutes), 1, 120, 25);
      const task = taskId ? tasksRef.current.find((t) => t.id === taskId) : null;
      const dateKey = getLocalDateKey();
      const sessionId = makeSafeId('sess');
      const currentSettings = settingsRef.current;
      const nextStreak = computeNextStreak(
        currentSettings.currentStreak,
        currentSettings.bestStreak,
        currentSettings.lastCompletedDate,
        dateKey,
      );
      const activeUser = userRef.current;

      if (activeUser && profileDocReadyRef.current) {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', activeUser.uid, 'sessions', sessionId), {
            ownerId: activeUser.uid,
            taskId: task ? task.id : '',
            taskTitle: task ? task.title.slice(0, SCHEMA_LIMITS.TITLE_MAX) : '',
            mode: 'focus',
            durationMinutes: safeDuration,
            dateKey,
            completedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'users', activeUser.uid), {
            currentStreak: nextStreak.currentStreak,
            bestStreak: nextStreak.bestStreak,
            lastCompletedDate: nextStreak.lastCompletedDate,
            updatedAt: serverTimestamp(),
          });
          if (task) {
            const nextPomos = clampNumber(
              task.completedPomodoros + 1,
              0,
              SCHEMA_LIMITS.COMPLETED_POMO_MAX,
              1,
            );
            batch.update(doc(db, 'users', activeUser.uid, 'tasks', task.id), {
              completedPomodoros: nextPomos,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${activeUser.uid}/sessions/${sessionId}`);
        }
      } else {
        const sessionObj: FocusSession = {
          id: sessionId,
          ownerId: 'guest',
          taskId: task ? task.id : '',
          taskTitle: task ? task.title : '',
          mode: 'focus',
          durationMinutes: safeDuration,
          dateKey,
          completedAtMs: Date.now(),
        };
        setSessions((prev) => [sessionObj, ...prev]);
        setSettings((prev) => ({
          ...prev,
          ...nextStreak,
        }));
        if (task) {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id
                ? {
                    ...t,
                    completedPomodoros: Math.min(SCHEMA_LIMITS.COMPLETED_POMO_MAX, t.completedPomodoros + 1),
                    updatedAtMs: Date.now(),
                  }
                : t,
            ),
          );
        }
      }

      maybeEmitWebhook('session.completed', {
        sessionId,
        taskId: task?.id || null,
        externalTaskId: task?.externalId || null,
        taskTitle: task?.title || 'Unassigned focus',
        durationMinutes: safeDuration,
        dateKey,
        currentStreak: nextStreak.currentStreak,
      });
    },
    [maybeEmitWebhook],
  );

  // Deduplicated bulk import for feed sync & Markdown/JSON handoff
  const importTaskCandidates = useCallback(
    async (
      candidates: ImportedTaskCandidate[],
      source: TaskSource,
    ): Promise<{ added: number; updated: number }> => {
      const existing = tasksRef.current;
      const byExternal = new Map<string, TaskItem>();
      for (const t of existing) {
        if (t.externalId) {
          byExternal.set(t.externalId, t);
        }
      }

      let added = 0;
      let updated = 0;
      const activeUser = userRef.current;
      const now = Date.now();

      if (activeUser && profileDocReadyRef.current) {
        const batch = writeBatch(db);
        for (const c of candidates.slice(0, 40)) {
          const match = c.externalId ? byExternal.get(c.externalId) : undefined;
          if (match) {
            if (
              match.title !== c.title ||
              match.estimatedPomodoros !== c.estimatedPomodoros ||
              match.completed !== c.completed
            ) {
              batch.update(doc(db, 'users', activeUser.uid, 'tasks', match.id), {
                title: c.title.slice(0, SCHEMA_LIMITS.TITLE_MAX),
                estimatedPomodoros: clampNumber(Math.round(c.estimatedPomodoros), 1, 50, 1),
                completed: Boolean(c.completed),
                updatedAt: serverTimestamp(),
              });
              updated++;
            }
          } else {
            const id = makeSafeId('task');
            batch.set(doc(db, 'users', activeUser.uid, 'tasks', id), {
              ownerId: activeUser.uid,
              title: c.title.slice(0, SCHEMA_LIMITS.TITLE_MAX),
              completed: Boolean(c.completed),
              completedPomodoros: 0,
              estimatedPomodoros: clampNumber(Math.round(c.estimatedPomodoros), 1, 50, 1),
              source,
              externalId: c.externalId.slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            added++;
          }
        }
        if (added > 0 || updated > 0) {
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `users/${activeUser.uid}/tasks`);
          }
        }
      } else {
        const nextTasks = [...existing];
        for (const c of candidates.slice(0, 40)) {
          const idx = c.externalId
            ? nextTasks.findIndex((t) => t.externalId === c.externalId)
            : -1;
          if (idx >= 0) {
            const m = nextTasks[idx];
            if (
              m.title !== c.title ||
              m.estimatedPomodoros !== c.estimatedPomodoros ||
              m.completed !== c.completed
            ) {
              nextTasks[idx] = {
                ...m,
                title: c.title.slice(0, SCHEMA_LIMITS.TITLE_MAX),
                estimatedPomodoros: clampNumber(Math.round(c.estimatedPomodoros), 1, 50, 1),
                completed: Boolean(c.completed),
                updatedAtMs: now,
              };
              updated++;
            }
          } else {
            nextTasks.unshift({
              id: makeSafeId('task'),
              ownerId: 'guest',
              title: c.title.slice(0, SCHEMA_LIMITS.TITLE_MAX),
              completed: Boolean(c.completed),
              completedPomodoros: 0,
              estimatedPomodoros: clampNumber(Math.round(c.estimatedPomodoros), 1, 50, 1),
              source,
              externalId: c.externalId.slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX),
              createdAtMs: now,
              updatedAtMs: now,
            });
            added++;
          }
        }
        setTasks(nextTasks);
      }

      return { added, updated };
    },
    [],
  );

  const syncFromFeed = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    const url = settingsRef.current.feedUrl;
    if (!url) {
      return { ok: false, message: 'Add an HTTPS task feed URL first.' };
    }
    const result = await fetchExternalTaskFeed(url);
    if (!result.ok) {
      return { ok: false, message: result.error };
    }
    const { added, updated } = await importTaskCandidates(result.tasks, 'feed');
    const syncedAt = new Date().toISOString();
    setSettings((prev) => ({ ...prev, lastSyncedAt: syncedAt }));
    const activeUser = userRef.current;
    if (activeUser && profileDocReadyRef.current) {
      try {
        await updateDoc(doc(db, 'users', activeUser.uid), {
          lastSyncedAt: syncedAt,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
      }
    }
    const msg =
      added === 0 && updated === 0
        ? `Checked ${result.tasks.length} tasks — already up to date.`
        : `Synced: ${added} added, ${updated} updated.`;
    pushToast(msg, 'success');
    return { ok: true, message: msg };
  }, [importTaskCandidates, pushToast]);

  const clearLocalGuestData = useCallback(() => {
    localStorage.removeItem(GUEST_STORAGE_KEY);
    if (!userRef.current) {
      setSettings({ ...DEFAULT_DESK_SETTINGS });
      setTasks([]);
      setSessions([]);
      setScratchpadDraftState('');
      lastSavedScratchpadRef.current = '';
      setActiveTaskId(null);
      pushToast('Local desk data cleared');
    }
  }, [pushToast]);

  const todayKey = getLocalDateKey();
  const todaySessions = useMemo(
    () => sessions.filter((s) => s.dateKey === todayKey),
    [sessions, todayKey],
  );
  const todayFocusMinutes = useMemo(
    () => todaySessions.reduce((sum, s) => sum + s.durationMinutes, 0),
    [todaySessions],
  );
  const effectiveStreak = useMemo(
    () => getEffectiveStreak(settings.currentStreak, settings.lastCompletedDate),
    [settings.currentStreak, settings.lastCompletedDate],
  );
  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) ?? null,
    [tasks, activeTaskId],
  );

  const value: DeskContextValue = {
    user,
    authReady,
    dataLoading,
    authBusy,
    settings,
    tasks,
    sessions,
    activeTaskId,
    activeTask,
    setActiveTaskId,
    scratchpadDraft,
    scratchpadStatus,
    setScratchpadDraft,
    flushScratchpad,
    effectiveStreak,
    todaySessions,
    todayFocusMinutes,
    resolvedTheme,
    hasPendingGuestMigration,
    toasts,
    pushToast,
    dismissToast,
    handleSignIn,
    handleSignOut,
    migrateGuestData,
    dismissGuestMigration,
    updateCoreSettings,
    updateTheme,
    updateDailyGoal,
    updateIntegrations,
    addTask,
    toggleTaskCompleted,
    editTask,
    incrementTaskPomodoro,
    deleteTask,
    recordFocusSession,
    importTaskCandidates,
    syncFromFeed,
    clearLocalGuestData,
  };

  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}

export function useDesk(): DeskContextValue {
  const ctx = useContext(DeskContext);
  if (!ctx) throw new Error('useDesk must be used inside DeskProvider');
  return ctx;
}

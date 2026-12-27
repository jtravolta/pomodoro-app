export type TimerMode = 'focus' | 'shortBreak' | 'longBreak';
export type ChimeTone = 'bowl' | 'bell' | 'marimba';
export type ThemePreference = 'light' | 'dark' | 'system';
export type TaskSource = 'local' | 'feed' | 'import';
export type AppView = 'desk' | 'insights' | 'settings';
export type WebhookEventName =
  | 'session.completed'
  | 'task.created'
  | 'task.completed'
  | 'task.updated';

export const ALLOWED_WEBHOOK_EVENTS: WebhookEventName[] = [
  'session.completed',
  'task.created',
  'task.completed',
  'task.updated',
];

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const SCHEMA_LIMITS = {
  TITLE_MIN: 1,
  TITLE_MAX: 200,
  SCRATCHPAD_MAX: 5000,
  URL_MAX: 500,
  EXTERNAL_ID_MAX: 128,
  LAST_SYNCED_MAX: 40,
  DATE_KEY_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  DATE_KEY_OR_EMPTY_PATTERN: /^(\d{4}-\d{2}-\d{2})?$/,
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  HTTPS_URL_PATTERN: /^https:\/\/.+/,
  FOCUS_MIN: 1,
  FOCUS_MAX: 120,
  BREAK_MIN: 1,
  BREAK_MAX: 60,
  INTERVAL_MIN: 2,
  INTERVAL_MAX: 10,
  DAILY_GOAL_MIN: 1,
  DAILY_GOAL_MAX: 24,
  ESTIMATE_MIN: 1,
  ESTIMATE_MAX: 50,
  COMPLETED_POMO_MAX: 500,
  WEBHOOK_EVENTS_MAX: 10,
} as const;

export interface DeskSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  longBreakInterval: number;
  dailyGoal: number;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
  chimeEnabled: boolean;
  chimeTone: ChimeTone;
  chimeVolume: number;
  ambientAutoPlay: boolean;
  ambientRain: number;
  ambientBrown: number;
  ambientWind: number;
  theme: ThemePreference;
  scratchpad: string;
  currentStreak: number;
  bestStreak: number;
  lastCompletedDate: string;
  webhookUrl: string;
  webhookEnabled: boolean;
  webhookEvents: WebhookEventName[];
  feedUrl: string;
  lastSyncedAt: string;
  guestMigrated: boolean;
}

export const DEFAULT_DESK_SETTINGS: DeskSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
  dailyGoal: 8,
  autoStartBreaks: false,
  autoStartFocus: false,
  chimeEnabled: true,
  chimeTone: 'bowl',
  chimeVolume: 0.65,
  ambientAutoPlay: false,
  ambientRain: 0.35,
  ambientBrown: 0.25,
  ambientWind: 0.15,
  theme: 'system',
  scratchpad: '',
  currentStreak: 0,
  bestStreak: 0,
  lastCompletedDate: '',
  webhookUrl: '',
  webhookEnabled: false,
  webhookEvents: ['session.completed', 'task.completed'],
  feedUrl: '',
  lastSyncedAt: '',
  guestMigrated: false,
};

export interface TaskItem {
  id: string;
  ownerId: string;
  title: string;
  completed: boolean;
  completedPomodoros: number;
  estimatedPomodoros: number;
  source: TaskSource;
  externalId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface FocusSession {
  id: string;
  ownerId: string;
  taskId: string;
  taskTitle: string;
  mode: 'focus';
  durationMinutes: number;
  dateKey: string;
  completedAtMs: number;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'neutral' | 'success' | 'error';
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

export function computeNextStreak(
  currentStreak: number,
  bestStreak: number,
  lastCompletedDate: string,
  todayKey: string = getLocalDateKey(),
): { currentStreak: number; bestStreak: number; lastCompletedDate: string } {
  if (lastCompletedDate === todayKey) {
    return {
      currentStreak: Math.max(1, currentStreak),
      bestStreak: Math.max(bestStreak, Math.max(1, currentStreak)),
      lastCompletedDate: todayKey,
    };
  }
  const yesterdayKey = getPreviousDateKey(todayKey);
  const nextCurrent = lastCompletedDate === yesterdayKey ? currentStreak + 1 : 1;
  return {
    currentStreak: nextCurrent,
    bestStreak: Math.max(bestStreak, nextCurrent),
    lastCompletedDate: todayKey,
  };
}

export function getEffectiveStreak(currentStreak: number, lastCompletedDate: string): number {
  if (!lastCompletedDate || currentStreak <= 0) return 0;
  const today = getLocalDateKey();
  const yesterday = getPreviousDateKey(today);
  if (lastCompletedDate === today || lastCompletedDate === yesterday) {
    return currentStreak;
  }
  return 0;
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function makeSafeId(prefix = 'item'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

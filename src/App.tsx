/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Moon, Sun, X } from 'lucide-react';
import { audioEngine } from './audio';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FullscreenOverlay } from './components/FullscreenOverlay';
import { InsightsView } from './components/InsightsView';
import { Scratchpad } from './components/Scratchpad';
import { SettingsView } from './components/SettingsView';
import { TaskChecklist } from './components/TaskChecklist';
import { TimerDial } from './components/TimerDial';
import { DeskProvider, useDesk } from './store';
import {
  formatClock,
  formatDuration,
  type AppView,
  type TimerMode,
} from './types';

function getModeDurationSeconds(
  mode: TimerMode,
  settings: { focusMinutes: number; shortBreakMinutes: number; longBreakMinutes: number },
): number {
  if (mode === 'focus') return settings.focusMinutes * 60;
  if (mode === 'shortBreak') return settings.shortBreakMinutes * 60;
  return settings.longBreakMinutes * 60;
}

function DeskShell() {
  const {
    user,
    authBusy,
    dataLoading,
    settings,
    tasks,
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
    addTask,
    toggleTaskCompleted,
    editTask,
    incrementTaskPomodoro,
    deleteTask,
    recordFocusSession,
  } = useDesk();

  const [view, setView] = useState<AppView>('desk');
  const [mode, setMode] = useState<TimerMode>('focus');
  const [cycleCount, setCycleCount] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(settings.focusMinutes * 60);
  const [soundOpen, setSoundOpen] = useState(false);
  const [ambientPlaying, setAmbientPlaying] = useState(false);
  const [ambientMuted, setAmbientMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const endTimeRef = useRef<number | null>(null);
  const modeRef = useRef<TimerMode>(mode);
  modeRef.current = mode;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeTaskIdRef = useRef(activeTaskId);
  activeTaskIdRef.current = activeTaskId;
  const cycleCountRef = useRef(cycleCount);
  cycleCountRef.current = cycleCount;
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const totalSeconds = getModeDurationSeconds(mode, settings);

  // Sync timer duration when idle and user updates settings
  useEffect(() => {
    if (!isRunning && endTimeRef.current === null) {
      const nextTotal = getModeDurationSeconds(mode, settings);
      setRemainingSeconds(nextTotal);
    }
  }, [
    mode,
    settings.focusMinutes,
    settings.shortBreakMinutes,
    settings.longBreakMinutes,
    isRunning,
  ]);

  // Close account popover on outside click
  useEffect(() => {
    if (!accountOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClick);
    return () => window.removeEventListener('mousedown', handleClick);
  }, [accountOpen]);

  // Ambient audio engine sync
  useEffect(() => {
    const activePlayback = settings.ambientAutoPlay
      ? ambientPlaying && isRunning && mode === 'focus'
      : ambientPlaying;
    audioEngine.updateAmbient({
      rain: settings.ambientRain,
      brown: settings.ambientBrown,
      wind: settings.ambientWind,
      muted: ambientMuted,
      playing: activePlayback,
    });
  }, [
    ambientPlaying,
    ambientMuted,
    isRunning,
    mode,
    settings.ambientAutoPlay,
    settings.ambientRain,
    settings.ambientBrown,
    settings.ambientWind,
  ]);

  // Update browser tab title while running
  useEffect(() => {
    if (isRunning) {
      const label =
        mode === 'focus' ? 'Focus' : mode === 'shortBreak' ? 'Short break' : 'Long break';
      document.title = `${formatClock(remainingSeconds)} · ${label} — Stilldesk`;
    } else {
      document.title = 'Stilldesk — Calm Pomodoro Focus Timer & Study Desk';
    }
  }, [isRunning, remainingSeconds, mode]);

  const advanceInterval = useCallback(
    (completedNaturally: boolean) => {
      const curMode = modeRef.current;
      const curSettings = settingsRef.current;
      const curCycle = cycleCountRef.current;

      endTimeRef.current = null;

      if (curMode === 'focus') {
        const nextCycle = curCycle + 1;
        setCycleCount(nextCycle);

        if (completedNaturally) {
          if (curSettings.chimeEnabled) {
            audioEngine.playChime(curSettings.chimeTone, curSettings.chimeVolume);
          }
          void recordFocusSession(curSettings.focusMinutes, activeTaskIdRef.current);
          pushToast(
            `Focus complete — ${curSettings.focusMinutes} min logged`,
            'success',
          );
        }

        const isLongBreak = nextCycle % curSettings.longBreakInterval === 0;
        const nextMode: TimerMode = isLongBreak ? 'longBreak' : 'shortBreak';
        const nextDur = getModeDurationSeconds(nextMode, curSettings);
        setMode(nextMode);
        setRemainingSeconds(nextDur);

        if (completedNaturally && curSettings.autoStartBreaks) {
          endTimeRef.current = Date.now() + nextDur * 1000;
          setIsRunning(true);
        } else {
          setIsRunning(false);
        }
      } else {
        if (completedNaturally && curSettings.chimeEnabled) {
          audioEngine.playChime(curSettings.chimeTone, curSettings.chimeVolume);
          pushToast('Break complete — ready when you are', 'neutral');
        }
        const nextDur = getModeDurationSeconds('focus', curSettings);
        setMode('focus');
        setRemainingSeconds(nextDur);

        if (completedNaturally && curSettings.autoStartFocus) {
          endTimeRef.current = Date.now() + nextDur * 1000;
          setIsRunning(true);
        } else {
          setIsRunning(false);
        }
      }
    },
    [pushToast, recordFocusSession],
  );

  // Drift-free wall-clock countdown loop
  useEffect(() => {
    if (!isRunning) return;
    if (endTimeRef.current === null) {
      endTimeRef.current = Date.now() + remainingSeconds * 1000;
    }

    const tick = () => {
      if (endTimeRef.current === null) return;
      const msLeft = endTimeRef.current - Date.now();
      if (msLeft <= 0) {
        setRemainingSeconds(0);
        advanceInterval(true);
      } else {
        setRemainingSeconds(Math.ceil(msLeft / 1000));
      }
    };

    const timerId = window.setInterval(tick, 250);
    return () => window.clearInterval(timerId);
  }, [isRunning, advanceInterval]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleRun = useCallback(() => {
    if (isRunning) {
      if (endTimeRef.current !== null) {
        const left = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
        setRemainingSeconds(left);
      }
      endTimeRef.current = null;
      setIsRunning(false);
    } else {
      const startFrom = remainingSeconds > 0 ? remainingSeconds : getModeDurationSeconds(mode, settings);
      setRemainingSeconds(startFrom);
      endTimeRef.current = Date.now() + startFrom * 1000;
      setIsRunning(true);
      if (settings.ambientAutoPlay && mode === 'focus' && !ambientPlaying) {
        setAmbientPlaying(true);
        setAmbientMuted(false);
      }
    }
  }, [isRunning, remainingSeconds, mode, settings, ambientPlaying]);

  const handleReset = useCallback(() => {
    endTimeRef.current = null;
    setIsRunning(false);
    setRemainingSeconds(getModeDurationSeconds(mode, settings));
  }, [mode, settings]);

  const handleModeChange = useCallback(
    (nextMode: TimerMode) => {
      endTimeRef.current = null;
      setIsRunning(false);
      setMode(nextMode);
      setRemainingSeconds(getModeDurationSeconds(nextMode, settings));
    },
    [settings],
  );

  const handleSkip = useCallback(() => {
    advanceInterval(false);
  }, [advanceInterval]);

  const handleToggleAmbientMute = useCallback(() => {
    if (!ambientPlaying) {
      setAmbientPlaying(true);
      setAmbientMuted(false);
    } else {
      setAmbientMuted((m) => !m);
    }
  }, [ambientPlaying]);

  const handleChangeAmbient = useCallback(
    (channel: 'rain' | 'brown' | 'wind', value: number) => {
      if (channel === 'rain') void updateCoreSettings({ ambientRain: value });
      else if (channel === 'brown') void updateCoreSettings({ ambientBrown: value });
      else void updateCoreSettings({ ambientWind: value });
      if (value > 0 && !ambientPlaying) {
        setAmbientPlaying(true);
        setAmbientMuted(false);
      }
    },
    [ambientPlaying, updateCoreSettings],
  );

  // Keyboard shortcuts (Space, R, F, M, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement | null)?.isContentEditable;

      if (e.key === 'Escape' && fullscreen) {
        e.preventDefault();
        setFullscreen(false);
        return;
      }

      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space' && (view === 'desk' || fullscreen)) {
        e.preventDefault();
        handleToggleRun();
      } else if (e.key.toLowerCase() === 'r' && (view === 'desk' || fullscreen)) {
        e.preventDefault();
        handleReset();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFullscreen((open) => !open);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        handleToggleAmbientMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, fullscreen, handleToggleRun, handleReset, handleToggleAmbientMute]);

  const dailyPct = Math.min(
    100,
    Math.round((todaySessions.length / Math.max(1, settings.dailyGoal)) * 100),
  );

  const toggleThemeQuick = () => {
    void updateTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-16 bg-canvas/90 backdrop-blur-md border-b border-hairline">
        <div className="max-w-6xl mx-auto h-full px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setView('desk')}
            className="font-display text-xl font-medium tracking-tight text-ink whitespace-nowrap shrink-0 cursor-pointer"
          >
            Stilldesk
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav aria-label="Primary navigation" className="flex items-center gap-6">
            {([
              ['desk', 'Desk'],
              ['insights', 'Insights'],
              ['settings', 'Settings'],
            ] as [AppView, string][]).map(([id, label]) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-ink' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 bottom-0 h-[2px] bg-focus"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme switch + Account action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleThemeQuick}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            {user ? (
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountOpen((o) => !o)}
                  aria-expanded={accountOpen}
                  aria-label="Account menu"
                  className="h-9 inline-flex items-center gap-2 pl-1 pr-2.5 rounded-lg hover:bg-surface-muted transition-colors cursor-pointer whitespace-nowrap"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Account avatar'}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover border border-hairline"
                    />
                  ) : (
                    <span className="w-7 h-7 rounded-full bg-focus-soft text-focus inline-flex items-center justify-center text-xs font-medium">
                      {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden sm:inline text-xs font-medium text-ink max-w-[100px] truncate">
                    {user.displayName?.split(' ')[0] || 'Account'}
                  </span>
                </button>
                {accountOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-xl bg-surface border border-hairline shadow-lg p-2 z-40">
                    <div className="px-3 py-2 border-b border-hairline mb-1">
                      <div className="text-xs font-medium text-ink truncate">
                        {user.displayName || 'Signed in'}
                      </div>
                      <div className="text-[11px] text-ink-muted truncate">{user.email}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        setView('settings');
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-ink hover:bg-surface-muted rounded-lg cursor-pointer"
                    >
                      Settings &amp; integrations
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        void handleSignOut();
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-danger hover:bg-danger-soft rounded-lg cursor-pointer"
                    >
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                className="h-9 px-3.5 text-xs font-medium rounded-lg bg-focus text-white dark:text-[#101513] hover:bg-focus-hover disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {authBusy ? 'Signing in…' : 'Sign in'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* One-click guest data migration notice */}
      {hasPendingGuestMigration && (
        <div className="border-b border-hairline bg-surface">
          <div className="max-w-6xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-ink-muted">
              You have local study desk progress saved on this browser. Would you like to copy it to your cloud account?
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => void migrateGuestData()}
                className="font-medium text-focus hover:underline cursor-pointer whitespace-nowrap"
              >
                Import local data
              </button>
              <button
                type="button"
                onClick={() => void dismissGuestMigration()}
                className="text-ink-faint hover:text-ink cursor-pointer whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Viewport */}
      <main className="flex-1">
        {view === 'desk' && (
          <div className="max-w-6xl mx-auto px-6 py-6 lg:py-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
              {/* Left Focal Anchor (~58%) */}
              <div className="lg:col-span-7">
                <TimerDial
                  mode={mode}
                  remainingSeconds={remainingSeconds}
                  totalSeconds={totalSeconds}
                  isRunning={isRunning}
                  cycleCount={cycleCount}
                  longBreakInterval={settings.longBreakInterval}
                  activeTask={activeTask}
                  soundOpen={soundOpen}
                  ambientPlaying={ambientPlaying}
                  ambientMuted={ambientMuted}
                  rainLevel={settings.ambientRain}
                  brownLevel={settings.ambientBrown}
                  windLevel={settings.ambientWind}
                  ambientAutoPlay={settings.ambientAutoPlay}
                  chimeEnabled={settings.chimeEnabled}
                  chimeTone={settings.chimeTone}
                  chimeVolume={settings.chimeVolume}
                  onModeChange={handleModeChange}
                  onToggleRun={handleToggleRun}
                  onReset={handleReset}
                  onSkip={handleSkip}
                  onOpenFullscreen={() => setFullscreen(true)}
                  onToggleSoundDrawer={() => setSoundOpen((o) => !o)}
                  onToggleAmbientPlay={() => {
                    if (ambientPlaying) {
                      setAmbientPlaying(false);
                    } else {
                      setAmbientPlaying(true);
                      setAmbientMuted(false);
                    }
                  }}
                  onToggleAmbientMute={handleToggleAmbientMute}
                  onChangeAmbient={handleChangeAmbient}
                  onToggleAmbientAutoPlay={() =>
                    void updateCoreSettings({ ambientAutoPlay: !settings.ambientAutoPlay })
                  }
                  onPreviewChime={() =>
                    audioEngine.playChime(settings.chimeTone, settings.chimeVolume || 0.65)
                  }
                />
              </div>

              {/* Right Calm Workspace Rail (~42%) */}
              <div className="lg:col-span-5">
                {/* Compact Daily Goal & Streak Strip */}
                <section aria-label="Daily focus summary" className="pb-5">
                  <div className="flex items-baseline justify-between gap-4 mb-2.5">
                    <div className="flex items-baseline gap-2 text-sm text-ink">
                      <span className="font-mono font-medium tabular-nums">
                        {todaySessions.length}/{settings.dailyGoal}
                      </span>
                      <span className="text-ink-muted">today</span>
                      <span aria-hidden="true" className="text-hairline-strong">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-ink-muted text-xs">
                        {formatDuration(todayFocusMinutes)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setView('insights')}
                      className="text-xs text-ink-muted hover:text-ink transition-colors font-mono tabular-nums whitespace-nowrap cursor-pointer"
                    >
                      {effectiveStreak} day streak
                    </button>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-focus transition-[width] duration-300 ease-out"
                      style={{ width: `${dailyPct}%` }}
                    />
                  </div>
                </section>

                <TaskChecklist
                  tasks={tasks}
                  activeTaskId={activeTaskId}
                  loading={dataLoading}
                  onSelectTask={(id) => setActiveTaskId(id)}
                  onAddTask={async (title, est) => {
                    await addTask(title, est, 'local', '');
                  }}
                  onToggleTask={toggleTaskCompleted}
                  onEditTask={editTask}
                  onIncrementPomodoro={incrementTaskPomodoro}
                  onDeleteTask={deleteTask}
                />

                <Scratchpad
                  value={scratchpadDraft}
                  status={scratchpadStatus}
                  onChange={setScratchpadDraft}
                  onBlur={() => void flushScratchpad()}
                />
              </div>
            </div>
          </div>
        )}

        {view === 'insights' && <InsightsView onGoToDesk={() => setView('desk')} />}
        {view === 'settings' && <SettingsView />}
      </main>

      {/* Fullscreen Distraction-Free Overlay */}
      <FullscreenOverlay
        open={fullscreen}
        mode={mode}
        remainingSeconds={remainingSeconds}
        totalSeconds={totalSeconds}
        isRunning={isRunning}
        activeTask={activeTask}
        ambientPlaying={ambientPlaying}
        ambientMuted={ambientMuted}
        onToggleRun={handleToggleRun}
        onSkip={handleSkip}
        onToggleMute={handleToggleAmbientMute}
        onClose={() => setFullscreen(false)}
      />

      {/* Quiet non-blocking toast stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs shadow-sm bg-surface ${
                toast.tone === 'error'
                  ? 'border-danger/40 text-danger'
                  : toast.tone === 'success'
                    ? 'border-focus/40 text-ink'
                    : 'border-hairline text-ink'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-ink-faint hover:text-ink cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DeskProvider>
        <DeskShell />
      </DeskProvider>
    </ErrorBoundary>
  );
}

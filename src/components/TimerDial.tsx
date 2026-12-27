import {
  CloudRain,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Waves,
  Wind,
} from 'lucide-react';
import type { ChimeTone, TaskItem, TimerMode } from '../types';
import { formatClock } from '../types';

interface TimerDialProps {
  mode: TimerMode;
  remainingSeconds: number;
  totalSeconds: number;
  isRunning: boolean;
  cycleCount: number;
  longBreakInterval: number;
  activeTask: TaskItem | null;
  soundOpen: boolean;
  ambientPlaying: boolean;
  ambientMuted: boolean;
  rainLevel: number;
  brownLevel: number;
  windLevel: number;
  ambientAutoPlay: boolean;
  chimeEnabled: boolean;
  chimeTone: ChimeTone;
  chimeVolume: number;
  onModeChange: (mode: TimerMode) => void;
  onToggleRun: () => void;
  onReset: () => void;
  onSkip: () => void;
  onOpenFullscreen: () => void;
  onToggleSoundDrawer: () => void;
  onToggleAmbientPlay: () => void;
  onToggleAmbientMute: () => void;
  onChangeAmbient: (channel: 'rain' | 'brown' | 'wind', value: number) => void;
  onToggleAmbientAutoPlay: () => void;
  onPreviewChime: () => void;
}

const MODE_LABELS: Record<TimerMode, string> = {
  focus: 'Focus',
  shortBreak: 'Short break',
  longBreak: 'Long break',
};

const MODE_HINT: Record<TimerMode, string> = {
  focus: 'Steady, uninterrupted focus',
  shortBreak: 'Step away and stretch',
  longBreak: 'Rest and reset your attention',
};

export function TimerDial({
  mode,
  remainingSeconds,
  totalSeconds,
  isRunning,
  cycleCount,
  longBreakInterval,
  activeTask,
  soundOpen,
  ambientPlaying,
  ambientMuted,
  rainLevel,
  brownLevel,
  windLevel,
  ambientAutoPlay,
  chimeEnabled,
  chimeTone,
  chimeVolume,
  onModeChange,
  onToggleRun,
  onReset,
  onSkip,
  onOpenFullscreen,
  onToggleSoundDrawer,
  onToggleAmbientPlay,
  onToggleAmbientMute,
  onChangeAmbient,
  onToggleAmbientAutoPlay,
  onPreviewChime,
}: TimerDialProps) {
  const radius = 128;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(1, totalSeconds);
  const progress = Math.max(0, Math.min(1, 1 - remainingSeconds / safeTotal));
  const strokeDashoffset = circumference * (1 - progress);

  const accentStroke =
    mode === 'focus'
      ? 'stroke-focus'
      : mode === 'shortBreak'
        ? 'stroke-short'
        : 'stroke-long';

  const primaryBg =
    mode === 'focus'
      ? 'bg-focus hover:bg-focus-hover'
      : mode === 'shortBreak'
        ? 'bg-short hover:bg-short-hover'
        : 'bg-long hover:bg-long-hover';

  const activeModeDot =
    mode === 'focus'
      ? 'bg-focus'
      : mode === 'shortBreak'
        ? 'bg-short'
        : 'bg-long';

  const completedInCycle = cycleCount % longBreakInterval;

  return (
    <section
      aria-label="Focus timer"
      className="flex flex-col items-center justify-between pt-4 pb-6 lg:pt-8"
    >
      {/* Mode segmented tabs */}
      <div
        role="tablist"
        aria-label="Timer mode"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-muted border border-hairline"
      >
        {(['focus', 'shortBreak', 'longBreak'] as TimerMode[]).map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onModeChange(m)}
              className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40 ${
                active
                  ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          );
        })}
      </div>

      {/* Focal circular countdown dial */}
      <div className="relative mt-8 mb-6 flex items-center justify-center w-[300px] h-[300px] sm:w-[324px] sm:h-[324px]">
        <svg
          className="w-full h-full -rotate-90"
          viewBox="0 0 288 288"
          aria-hidden="true"
        >
          <circle
            cx="144"
            cy="144"
            r={radius}
            fill="none"
            strokeWidth="5"
            className="stroke-hairline"
          />
          <circle
            cx="144"
            cy="144"
            r={radius}
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className={`${accentStroke} transition-[stroke-dashoffset] duration-300 ease-linear`}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <span className="text-xs font-medium text-ink-muted mb-2">
            {MODE_LABELS[mode]}
          </span>
          <div
            className="font-mono text-6xl sm:text-[68px] font-medium tracking-tight text-ink tabular-nums leading-none"
            aria-live="off"
          >
            {formatClock(remainingSeconds)}
          </div>
          <p className="mt-3 text-xs text-ink-faint max-w-[200px] truncate">
            {mode === 'focus' && activeTask ? activeTask.title : MODE_HINT[mode]}
          </p>

          {/* Honest cycle progression toward long break */}
          <div
            className="mt-5 flex items-center gap-2"
            aria-label={`Session ${completedInCycle} of ${longBreakInterval} before long break`}
            title={`${completedInCycle} of ${longBreakInterval} focus sessions before a long break`}
          >
            {Array.from({ length: longBreakInterval }).map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 w-1.5 rounded-full transition-colors ${
                  idx < completedInCycle ? activeModeDot : 'bg-hairline-strong'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Primary transport controls */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onReset}
          aria-label="Reset timer"
          title="Reset timer (R)"
          className="h-11 w-11 inline-flex items-center justify-center rounded-xl border border-hairline bg-surface text-ink-muted hover:text-ink hover:border-hairline-strong transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleRun}
          className={`h-12 px-8 inline-flex items-center justify-center gap-2.5 rounded-xl text-sm font-medium text-white dark:text-[#101513] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40 ${primaryBg}`}
        >
          {isRunning ? (
            <>
              <Pause className="w-4 h-4 fill-current" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>{remainingSeconds < safeTotal ? 'Resume' : 'Start'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onSkip}
          aria-label="Skip to next interval"
          title="Skip interval"
          className="h-11 w-11 inline-flex items-center justify-center rounded-xl border border-hairline bg-surface text-ink-muted hover:text-ink hover:border-hairline-strong transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40"
        >
          <SkipForward className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenFullscreen}
          aria-label="Open fullscreen focus mode"
          title="Fullscreen focus mode (F)"
          className="h-11 w-11 inline-flex items-center justify-center rounded-xl border border-hairline bg-surface text-ink-muted hover:text-ink hover:border-hairline-strong transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Subtle shortcut line + ambient sound trigger */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-ink-muted">
        <button
          type="button"
          onClick={onToggleSoundDrawer}
          aria-expanded={soundOpen}
          className={`inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40 ${
            soundOpen || ambientPlaying
              ? 'bg-surface text-ink border border-hairline'
              : 'hover:text-ink'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Ambient sound{ambientPlaying && !ambientMuted ? ' · On' : ''}</span>
        </button>

        <span aria-hidden="true" className="text-hairline-strong hidden sm:inline">
          ·
        </span>

        <button
          type="button"
          onClick={onPreviewChime}
          className="py-1.5 hover:text-ink transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/40"
        >
          {chimeEnabled ? `Chime: ${chimeTone} (${Math.round(chimeVolume * 100)}%)` : 'Chime muted'}
        </button>

        <span aria-hidden="true" className="text-hairline-strong hidden sm:inline">
          ·
        </span>

        <span className="hidden sm:inline text-ink-faint">
          Space start · R reset · F focus view
        </span>
      </div>

      {/* Expandable Ambient Sound Mixer */}
      {soundOpen && (
        <div className="mt-5 w-full max-w-md border-t border-hairline pt-5">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onToggleAmbientPlay}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  ambientPlaying
                    ? 'bg-focus text-white dark:text-[#101513] border-focus'
                    : 'bg-surface text-ink border-hairline hover:border-hairline-strong'
                }`}
              >
                {ambientPlaying ? 'Stop sound' : 'Play ambient'}
              </button>
              <button
                type="button"
                onClick={onToggleAmbientMute}
                aria-label={ambientMuted ? 'Unmute ambient sound' : 'Mute ambient sound'}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-hairline bg-surface text-ink-muted hover:text-ink transition-colors cursor-pointer"
              >
                {ambientMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={ambientAutoPlay}
                onChange={onToggleAmbientAutoPlay}
                className="accent-focus w-3.5 h-3.5 rounded cursor-pointer"
              />
              <span>Only while focusing</span>
            </label>
          </div>

          <div className="space-y-3.5">
            <div className="flex items-center gap-3">
              <CloudRain className="w-4 h-4 text-ink-muted shrink-0" />
              <label htmlFor="mix-rain" className="text-xs text-ink w-20 shrink-0">
                Rain
              </label>
              <input
                id="mix-rain"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={rainLevel}
                onChange={(e) => onChangeAmbient('rain', Number(e.target.value))}
                className="desk-slider flex-1"
              />
              <span className="font-mono text-xs text-ink-muted tabular-nums w-9 text-right">
                {Math.round(rainLevel * 100)}%
              </span>
            </div>

            <div className="flex items-center gap-3">
              <Waves className="w-4 h-4 text-ink-muted shrink-0" />
              <label htmlFor="mix-brown" className="text-xs text-ink w-20 shrink-0">
                Brown noise
              </label>
              <input
                id="mix-brown"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={brownLevel}
                onChange={(e) => onChangeAmbient('brown', Number(e.target.value))}
                className="desk-slider flex-1"
              />
              <span className="font-mono text-xs text-ink-muted tabular-nums w-9 text-right">
                {Math.round(brownLevel * 100)}%
              </span>
            </div>

            <div className="flex items-center gap-3">
              <Wind className="w-4 h-4 text-ink-muted shrink-0" />
              <label htmlFor="mix-wind" className="text-xs text-ink w-20 shrink-0">
                Soft wind
              </label>
              <input
                id="mix-wind"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={windLevel}
                onChange={(e) => onChangeAmbient('wind', Number(e.target.value))}
                className="desk-slider flex-1"
              />
              <span className="font-mono text-xs text-ink-muted tabular-nums w-9 text-right">
                {Math.round(windLevel * 100)}%
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

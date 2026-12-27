import { useEffect } from 'react';
import { Minimize2, Pause, Play, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { TaskItem, TimerMode } from '../types';
import { formatClock } from '../types';

interface FullscreenOverlayProps {
  open: boolean;
  mode: TimerMode;
  remainingSeconds: number;
  totalSeconds: number;
  isRunning: boolean;
  activeTask: TaskItem | null;
  ambientPlaying: boolean;
  ambientMuted: boolean;
  onToggleRun: () => void;
  onSkip: () => void;
  onToggleMute: () => void;
  onClose: () => void;
}

const MODE_TEXT: Record<TimerMode, string> = {
  focus: 'Focus',
  shortBreak: 'Short break',
  longBreak: 'Long break',
};

export function FullscreenOverlay({
  open,
  mode,
  remainingSeconds,
  totalSeconds,
  isRunning,
  activeTask,
  ambientPlaying,
  ambientMuted,
  onToggleRun,
  onSkip,
  onToggleMute,
  onClose,
}: FullscreenOverlayProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const radius = 158;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(1, totalSeconds);
  const progress = Math.max(0, Math.min(1, 1 - remainingSeconds / safeTotal));
  const strokeDashoffset = circumference * (1 - progress);

  const strokeColor =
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen focus timer"
      className="fixed inset-0 z-50 bg-canvas text-ink flex flex-col items-center justify-between p-6 sm:p-10 transition-opacity duration-200"
    >
      <div className="w-full max-w-5xl flex items-center justify-between">
        <span className="font-display text-lg text-ink-muted">Stilldesk</span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink-muted hover:text-ink hover:border-hairline-strong transition-colors cursor-pointer"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>Exit fullscreen</span>
        </button>
      </div>

      <div className="flex flex-col items-center justify-center flex-1">
        <span className="text-sm text-ink-muted mb-6">{MODE_TEXT[mode]}</span>

        <div className="relative w-[320px] h-[320px] sm:w-[390px] sm:h-[390px] flex items-center justify-center">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 360 360" aria-hidden="true">
            <circle
              cx="180"
              cy="180"
              r={radius}
              fill="none"
              strokeWidth="4"
              className="stroke-hairline"
            />
            <circle
              cx="180"
              cy="180"
              r={radius}
              fill="none"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className={`${strokeColor} transition-[stroke-dashoffset] duration-300 ease-linear`}
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
            <div className="font-mono text-7xl sm:text-[86px] font-medium tracking-tight tabular-nums leading-none text-ink">
              {formatClock(remainingSeconds)}
            </div>
            {mode === 'focus' && activeTask && (
              <p className="mt-5 text-sm text-ink-muted max-w-[260px] truncate">
                {activeTask.title}
              </p>
            )}
          </div>
        </div>

        <div className="mt-10 flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={ambientMuted || !ambientPlaying ? 'Enable ambient sound' : 'Mute ambient sound'}
            className="h-12 w-12 inline-flex items-center justify-center rounded-xl border border-hairline bg-surface text-ink-muted hover:text-ink transition-colors cursor-pointer"
          >
            {ambientMuted || !ambientPlaying ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleRun}
            className={`h-12 px-10 inline-flex items-center justify-center gap-2.5 rounded-xl text-sm font-medium text-white dark:text-[#101513] transition-colors cursor-pointer ${primaryBg}`}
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
            aria-label="Skip interval"
            className="h-12 w-12 inline-flex items-center justify-center rounded-xl border border-hairline bg-surface text-ink-muted hover:text-ink transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>
      </div>

      <p className="text-xs text-ink-faint">Space start/pause · M mute · Esc exit</p>
    </div>
  );
}

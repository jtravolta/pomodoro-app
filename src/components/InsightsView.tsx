import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useDesk } from '../store';
import { formatDuration, getLocalDateKey } from '../types';

interface InsightsViewProps {
  onGoToDesk: () => void;
}

interface DayBucket {
  dateKey: string;
  label: string;
  fullLabel: string;
  minutes: number;
  count: number;
  isToday: boolean;
}

export function InsightsView({ onGoToDesk }: InsightsViewProps) {
  const {
    settings,
    sessions,
    effectiveStreak,
    todaySessions,
    todayFocusMinutes,
    updateDailyGoal,
  } = useDesk();

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const days = useMemo<DayBucket[]>(() => {
    const map = new Map<string, { minutes: number; count: number }>();
    for (const s of sessions) {
      const existing = map.get(s.dateKey) || { minutes: 0, count: 0 };
      map.set(s.dateKey, {
        minutes: existing.minutes + s.durationMinutes,
        count: existing.count + 1,
      });
    }

    const today = new Date();
    const todayKey = getLocalDateKey(today);
    const list: DayBucket[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = getLocalDateKey(d);
      const entry = map.get(key) || { minutes: 0, count: 0 };
      list.push({
        dateKey: key,
        label: d.toLocaleDateString(undefined, { weekday: 'short' }),
        fullLabel: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
        minutes: entry.minutes,
        count: entry.count,
        isToday: key === todayKey,
      });
    }
    return list;
  }, [sessions]);

  const weeklyMinutes = useMemo(() => days.reduce((sum, d) => sum + d.minutes, 0), [days]);
  const weeklyCount = useMemo(() => days.reduce((sum, d) => sum + d.count, 0), [days]);
  const maxMinutes = Math.max(30, ...days.map((d) => d.minutes));

  const dailyPct = Math.min(100, Math.round((todaySessions.length / Math.max(1, settings.dailyGoal)) * 100));
  const hoveredDay = days.find((d) => d.dateKey === hoveredKey) || null;
  const recentSessions = sessions.slice(0, 15);

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <header className="mb-10">
        <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
          Focus insights
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Track daily momentum, streaks, and completed focus blocks over the past week.
        </p>
      </header>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-hairline divide-y lg:divide-y-0 lg:divide-x divide-hairline">
        <div className="py-6 lg:pr-6">
          <div className="text-xs text-ink-muted mb-1.5">Current streak</div>
          <div className="font-mono text-3xl font-medium tabular-nums text-ink">
            {effectiveStreak}
            <span className="text-sm font-sans font-normal text-ink-muted ml-1.5">
              {effectiveStreak === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>

        <div className="py-6 lg:px-6 pl-4 lg:pl-6">
          <div className="text-xs text-ink-muted mb-1.5">Best streak</div>
          <div className="font-mono text-3xl font-medium tabular-nums text-ink">
            {settings.bestStreak}
            <span className="text-sm font-sans font-normal text-ink-muted ml-1.5">
              {settings.bestStreak === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>

        <div className="py-6 lg:px-6">
          <div className="text-xs text-ink-muted mb-1.5">Today’s focus</div>
          <div className="font-mono text-3xl font-medium tabular-nums text-ink">
            {formatDuration(todayFocusMinutes)}
          </div>
          <div className="text-xs text-ink-faint mt-1 font-mono tabular-nums">
            {todaySessions.length} {todaySessions.length === 1 ? 'session' : 'sessions'}
          </div>
        </div>

        <div className="py-6 lg:pl-6 pl-4 lg:pl-6">
          <div className="text-xs text-ink-muted mb-1.5">Total logged</div>
          <div className="font-mono text-3xl font-medium tabular-nums text-ink">
            {sessions.length}
          </div>
          <div className="text-xs text-ink-faint mt-1 font-mono tabular-nums">
            {formatDuration(weeklyMinutes)} last 7d
          </div>
        </div>
      </div>

      {/* Daily Focus Goal Bar */}
      <section className="mt-10 pb-8 border-b border-hairline">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="font-display text-xl font-medium text-ink">Daily goal</h2>
            <p className="text-xs text-ink-muted mt-1 font-mono tabular-nums">
              {todaySessions.length} of {settings.dailyGoal} focus sessions today ({dailyPct}%)
            </p>
          </div>
          <div className="inline-flex items-center gap-2 border border-hairline rounded-lg bg-surface p-1">
            <button
              type="button"
              onClick={() => void updateDailyGoal(settings.dailyGoal - 1)}
              disabled={settings.dailyGoal <= 1}
              aria-label="Decrease daily goal"
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-sm tabular-nums text-ink min-w-[3rem] text-center">
              {settings.dailyGoal}
            </span>
            <button
              type="button"
              onClick={() => void updateDailyGoal(settings.dailyGoal + 1)}
              disabled={settings.dailyGoal >= 24}
              aria-label="Increase daily goal"
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="w-full h-2.5 rounded-full bg-surface-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-focus transition-[width] duration-300 ease-out"
            style={{ width: `${dailyPct}%` }}
          />
        </div>
      </section>

      {/* Weekly History Bar Chart */}
      <section className="mt-10 pb-8 border-b border-hairline">
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-xl font-medium text-ink">Last 7 days</h2>
            <p className="text-xs text-ink-muted mt-1 font-mono tabular-nums">
              {weeklyCount} {weeklyCount === 1 ? 'session' : 'sessions'} · {formatDuration(weeklyMinutes)} total focus
            </p>
          </div>
          <div className="text-xs text-ink-muted h-5 font-mono tabular-nums">
            {hoveredDay
              ? `${hoveredDay.fullLabel}: ${formatDuration(hoveredDay.minutes)} (${hoveredDay.count})`
              : 'Hover a day for details'}
          </div>
        </div>

        <div className="grid grid-cols-7 gap-3 sm:gap-5 items-end h-48 pt-6">
          {days.map((day) => {
            const heightPct = day.minutes > 0 ? Math.max(8, Math.round((day.minutes / maxMinutes) * 100)) : 2;
            const isHovered = hoveredKey === day.dateKey;
            return (
              <div
                key={day.dateKey}
                onMouseEnter={() => setHoveredKey(day.dateKey)}
                onMouseLeave={() => setHoveredKey(null)}
                className="flex flex-col items-center h-full justify-end group cursor-default"
              >
                <span
                  className={`mb-2 font-mono text-[11px] tabular-nums transition-opacity ${
                    day.minutes > 0 || isHovered ? 'text-ink-muted opacity-100' : 'opacity-0'
                  }`}
                >
                  {day.minutes > 0 ? `${day.minutes}m` : '0m'}
                </span>
                <div className="w-full max-w-[44px] flex-1 flex items-end">
                  <div
                    className={`w-full rounded-t-md transition-all duration-200 ${
                      day.minutes === 0
                        ? 'bg-hairline'
                        : day.isToday
                          ? 'bg-focus'
                          : isHovered
                            ? 'bg-focus/85'
                            : 'bg-focus/55'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span
                  className={`mt-3 text-xs whitespace-nowrap ${
                    day.isToday ? 'font-semibold text-ink' : 'text-ink-muted'
                  }`}
                >
                  {day.isToday ? 'Today' : day.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Completed Sessions Log */}
      <section className="mt-10">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="font-display text-xl font-medium text-ink">Recent sessions</h2>
        </div>

        {recentSessions.length === 0 ? (
          <div className="py-12 border border-hairline rounded-xl bg-surface text-center px-6">
            <p className="text-sm text-ink-muted mb-5">
              Complete your first focus session to start building your history and streak.
            </p>
            <button
              type="button"
              onClick={onGoToDesk}
              className="px-5 py-2 text-sm font-medium rounded-lg bg-focus text-white dark:text-[#101513] hover:bg-focus-hover transition-colors cursor-pointer"
            >
              Return to desk
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-hairline">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-hairline text-left text-xs text-ink-muted">
                  <th className="py-3 pr-4 font-medium">Task</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 pl-4 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {recentSessions.map((session) => {
                  const dt = new Date(session.completedAtMs);
                  const dateLabel = dt.toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  });
                  const timeLabel = dt.toLocaleTimeString(undefined, {
                    hour: 'numeric',
                    minute: '2-digit',
                  });
                  return (
                    <tr key={session.id} className="hover:bg-surface-muted/50 transition-colors">
                      <td className="py-3 pr-4 text-ink">
                        {session.taskTitle || (
                          <span className="text-ink-faint">Unassigned focus</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-muted whitespace-nowrap font-mono tabular-nums">
                        {dateLabel} · {timeLabel}
                      </td>
                      <td className="py-3 pl-4 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                        {session.durationMinutes} min
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

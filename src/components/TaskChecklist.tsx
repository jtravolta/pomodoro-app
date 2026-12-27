import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { SCHEMA_LIMITS, type TaskItem } from '../types';

interface TaskChecklistProps {
  tasks: TaskItem[];
  activeTaskId: string | null;
  loading: boolean;
  onSelectTask: (id: string) => void;
  onAddTask: (title: string, estimatedPomodoros: number) => Promise<void>;
  onToggleTask: (id: string) => Promise<void>;
  onEditTask: (id: string, title: string, estimatedPomodoros: number) => Promise<void>;
  onIncrementPomodoro: (id: string) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
}

const SOURCE_LABEL: Record<TaskItem['source'], string> = {
  local: '',
  feed: 'Feed',
  import: 'Imported',
};

export function TaskChecklist({
  tasks,
  activeTaskId,
  loading,
  onSelectTask,
  onAddTask,
  onToggleTask,
  onEditTask,
  onIncrementPomodoro,
  onDeleteTask,
}: TaskChecklistProps) {
  const [filter, setFilter] = useState<'active' | 'done'>('active');
  const [title, setTitle] = useState('');
  const [estimate, setEstimate] = useState(2);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editEstimate, setEditEstimate] = useState(1);

  const openTasks = tasks.filter((t) => !t.completed);
  const doneTasks = tasks.filter((t) => t.completed);
  const visible = filter === 'active' ? openTasks : doneTasks;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setTitle('');
    await onAddTask(trimmed, estimate);
    setEstimate(2);
    setFilter('active');
  };

  const beginEdit = (task: TaskItem) => {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditEstimate(task.estimatedPomodoros);
  };

  const commitEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    await onEditTask(editingId, trimmed, editEstimate);
    setEditingId(null);
  };

  return (
    <section aria-label="Task checklist" className="py-5 border-t border-hairline">
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="flex items-baseline gap-2.5">
          <h2 className="font-display text-lg font-medium text-ink">Tasks</h2>
          <span className="text-xs text-ink-muted font-mono tabular-nums">
            {openTasks.length} open
          </span>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-surface-muted border border-hairline">
          <button
            type="button"
            onClick={() => setFilter('active')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              filter === 'active'
                ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Active ({openTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('done')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              filter === 'done'
                ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Done ({doneTasks.length})
          </button>
        </div>
      </div>

      {/* Inline quick-add form */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 mb-4">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={SCHEMA_LIMITS.TITLE_MAX}
          placeholder="Add a focus task..."
          aria-label="New task title"
          className="flex-1 min-w-0 h-10 px-3 text-sm bg-surface border border-hairline rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:border-focus transition-colors"
        />
        <label className="sr-only" htmlFor="new-task-est">
          Estimated pomodoros
        </label>
        <input
          id="new-task-est"
          type="number"
          min={1}
          max={20}
          value={estimate}
          onChange={(e) => setEstimate(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
          title="Estimated pomodoros"
          className="w-14 h-10 px-2 text-center font-mono text-sm tabular-nums bg-surface border border-hairline rounded-lg text-ink focus:outline-none focus:border-focus transition-colors"
        />
        <button
          type="submit"
          disabled={!title.trim()}
          aria-label="Add task"
          className="h-10 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-focus text-white dark:text-[#101513] text-sm font-medium hover:bg-focus-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Add</span>
        </button>
      </form>

      {/* Task rows */}
      {loading ? (
        <div className="space-y-2.5 py-2" aria-label="Loading tasks">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-12 rounded-lg bg-surface-muted animate-pulse" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-sm text-ink-muted">
            {filter === 'active'
              ? 'No active tasks yet. Add what you want to work on above.'
              : 'Completed tasks will appear here once you check them off.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-hairline">
          {visible.map((task) => {
            const isSelected = activeTaskId === task.id && !task.completed;
            const isEditing = editingId === task.id;
            const srcText = SOURCE_LABEL[task.source];

            if (isEditing) {
              return (
                <li key={task.id} className="py-2.5">
                  <form onSubmit={commitEdit} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      maxLength={SCHEMA_LIMITS.TITLE_MAX}
                      autoFocus
                      className="flex-1 min-w-0 h-9 px-2.5 text-sm bg-surface border border-focus rounded-md text-ink focus:outline-none"
                    />
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={editEstimate}
                      onChange={(e) => setEditEstimate(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                      className="w-12 h-9 px-1.5 text-center font-mono text-xs tabular-nums bg-surface border border-hairline rounded-md text-ink focus:outline-none focus:border-focus"
                    />
                    <button
                      type="submit"
                      aria-label="Save task edits"
                      className="h-9 px-2.5 rounded-md bg-focus text-white dark:text-[#101513] text-xs font-medium hover:bg-focus-hover cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      aria-label="Cancel edit"
                      className="h-9 w-9 inline-flex items-center justify-center rounded-md border border-hairline text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </li>
              );
            }

            return (
              <li
                key={task.id}
                className={`group flex items-start gap-3 py-3 px-2 -mx-2 rounded-lg transition-colors ${
                  isSelected ? 'bg-focus-soft/70' : 'hover:bg-surface-muted/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void onToggleTask(task.id)}
                  aria-label={task.completed ? `Mark "${task.title}" active` : `Complete "${task.title}"`}
                  className={`mt-0.5 h-5 w-5 shrink-0 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
                    task.completed
                      ? 'bg-focus border-focus text-white dark:text-[#101513]'
                      : 'border-hairline-strong bg-surface hover:border-focus'
                  }`}
                >
                  {task.completed && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                </button>

                <button
                  type="button"
                  onClick={() => !task.completed && onSelectTask(task.id)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div
                    className={`text-sm leading-snug break-words ${
                      task.completed ? 'line-through text-ink-faint' : 'text-ink font-medium'
                    }`}
                  >
                    {task.title}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-ink-muted font-mono tabular-nums">
                    <span>
                      {task.completedPomodoros}/{task.estimatedPomodoros} pomos
                    </span>
                    {isSelected && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans text-focus font-medium">Focusing</span>
                      </>
                    )}
                    {srcText && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{srcText}</span>
                      </>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                  {!task.completed && (
                    <button
                      type="button"
                      onClick={() => void onIncrementPomodoro(task.id)}
                      title="Log +1 completed pomodoro"
                      aria-label={`Add one pomodoro to ${task.title}`}
                      className="h-7 px-1.5 rounded-md font-mono text-[11px] font-medium text-ink-muted hover:text-ink hover:bg-surface border border-transparent hover:border-hairline transition-colors cursor-pointer"
                    >
                      +1
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => beginEdit(task)}
                    title="Edit task"
                    aria-label={`Edit ${task.title}`}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteTask(task.id)}
                    title="Delete task"
                    aria-label={`Delete ${task.title}`}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

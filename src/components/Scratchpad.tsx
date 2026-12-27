import { SCHEMA_LIMITS } from '../types';

interface ScratchpadProps {
  value: string;
  status: 'idle' | 'saving' | 'saved';
  onChange: (value: string) => void;
  onBlur: () => void;
}

export function Scratchpad({ value, status, onChange, onBlur }: ScratchpadProps) {
  return (
    <section aria-label="Session scratchpad" className="py-5 border-t border-hairline">
      <div className="flex items-center justify-between gap-4 mb-3">
        <h2 className="font-display text-lg font-medium text-ink">Scratchpad</h2>
        <div className="flex items-center gap-3 text-xs text-ink-faint">
          <span className="font-mono tabular-nums">
            {value.length}/{SCHEMA_LIMITS.SCRATCHPAD_MAX}
          </span>
          {status === 'saving' && <span>Saving…</span>}
          {status === 'saved' && value.length > 0 && <span>Saved</span>}
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="text-ink-muted hover:text-ink transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        maxLength={SCHEMA_LIMITS.SCRATCHPAD_MAX}
        rows={5}
        placeholder="Park stray thoughts, meeting follow-ups, or quick notes for this session..."
        aria-label="Session notes"
        className="w-full p-3.5 text-sm leading-relaxed bg-surface border border-hairline rounded-xl text-ink placeholder:text-ink-faint resize-y min-h-[120px] focus:outline-none focus:border-focus transition-colors"
      />
    </section>
  );
}

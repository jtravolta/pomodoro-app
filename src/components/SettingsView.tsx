import { useEffect, useState } from 'react';
import { Download, RefreshCw, Send, Upload, Volume2 } from 'lucide-react';
import { audioEngine } from '../audio';
import { useDesk } from '../store';
import {
  dispatchWebhookEvent,
  exportDigestJson,
  exportSessionsCsv,
  getLocalWebhookSecret,
  parseImportedTasks,
  setLocalWebhookSecret,
} from '../sync';
import {
  ALLOWED_WEBHOOK_EVENTS,
  SCHEMA_LIMITS,
  type ChimeTone,
  type ThemePreference,
  type WebhookEventName,
} from '../types';

const EVENT_LABELS: Record<WebhookEventName, string> = {
  'session.completed': 'Focus session completed',
  'task.created': 'Task created',
  'task.completed': 'Task completed',
  'task.updated': 'Task updated',
};

const TONE_LABELS: Record<ChimeTone, string> = {
  bowl: 'Singing bowl',
  bell: 'Soft bell',
  marimba: 'Warm marimba',
};

export function SettingsView() {
  const {
    user,
    authBusy,
    settings,
    tasks,
    sessions,
    effectiveStreak,
    handleSignIn,
    handleSignOut,
    updateCoreSettings,
    updateTheme,
    updateIntegrations,
    importTaskCandidates,
    syncFromFeed,
    clearLocalGuestData,
    pushToast,
  } = useDesk();

  // Integration form state
  const [webhookUrl, setWebhookUrl] = useState(settings.webhookUrl);
  const [webhookEnabled, setWebhookEnabled] = useState(settings.webhookEnabled);
  const [webhookEvents, setWebhookEvents] = useState<WebhookEventName[]>(settings.webhookEvents);
  const [webhookSecret, setWebhookSecret] = useState(() => getLocalWebhookSecret());
  const [feedUrl, setFeedUrl] = useState(settings.feedUrl);
  const [webhookStatus, setWebhookStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [feedStatus, setFeedStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [syncingFeed, setSyncingFeed] = useState(false);

  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);

  useEffect(() => {
    setWebhookUrl(settings.webhookUrl);
    setWebhookEnabled(settings.webhookEnabled);
    setWebhookEvents(settings.webhookEvents);
    setFeedUrl(settings.feedUrl);
  }, [settings.webhookUrl, settings.webhookEnabled, settings.webhookEvents, settings.feedUrl]);

  const toggleWebhookEvent = (ev: WebhookEventName) => {
    setWebhookEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev],
    );
  };

  const handleSaveIntegrations = async () => {
    const trimmedHook = webhookUrl.trim();
    const trimmedFeed = feedUrl.trim();
    if (trimmedHook && !SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(trimmedHook)) {
      setWebhookStatus({ ok: false, text: 'Webhook URL must start with https://' });
      return;
    }
    if (trimmedFeed && !SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(trimmedFeed)) {
      setFeedStatus({ ok: false, text: 'Feed URL must start with https://' });
      return;
    }
    setLocalWebhookSecret(webhookSecret);
    await updateIntegrations({
      webhookUrl: trimmedHook,
      webhookEnabled: trimmedHook ? webhookEnabled : false,
      webhookEvents,
      feedUrl: trimmedFeed,
    });
    setWebhookStatus(null);
    setFeedStatus(null);
    pushToast('Integration settings saved', 'success');
  };

  const handleTestWebhook = async () => {
    const trimmed = webhookUrl.trim();
    if (!trimmed || !SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(trimmed)) {
      setWebhookStatus({ ok: false, text: 'Enter a valid HTTPS webhook URL first.' });
      return;
    }
    setTestingWebhook(true);
    setWebhookStatus(null);
    const res = await dispatchWebhookEvent(
      trimmed,
      'webhook.test',
      {
        message: 'Test event from Stilldesk',
        currentStreak: effectiveStreak,
        openTasks: tasks.filter((t) => !t.completed).length,
      },
      webhookSecret,
    );
    setTestingWebhook(false);
    if (res.ok) {
      setWebhookStatus({
        ok: true,
        text: `Delivered successfully (HTTP ${res.status || 200}).`,
      });
    } else {
      setWebhookStatus({ ok: false, text: res.error || 'Delivery failed.' });
    }
  };

  const handleSyncFeedNow = async () => {
    const trimmed = feedUrl.trim();
    if (!trimmed || !SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(trimmed)) {
      setFeedStatus({ ok: false, text: 'Enter a valid HTTPS task feed URL first.' });
      return;
    }
    setLocalWebhookSecret(webhookSecret);
    if (trimmed !== settings.feedUrl) {
      await updateIntegrations({ feedUrl: trimmed });
    }
    setSyncingFeed(true);
    setFeedStatus(null);
    const res = await syncFromFeed();
    setSyncingFeed(false);
    setFeedStatus({ ok: res.ok, text: res.message });
  };

  const handleImportPaste = async () => {
    const candidates = parseImportedTasks(importText);
    if (candidates.length === 0) {
      setImportStatus('No tasks detected. Use Markdown lines like "- [ ] Task ~2" or JSON.');
      return;
    }
    const { added, updated } = await importTaskCandidates(candidates, 'import');
    setImportText('');
    setImportStatus(`Imported ${added} new ${added === 1 ? 'task' : 'tasks'}${updated ? ` · updated ${updated}` : ''}.`);
    pushToast(`Added ${added} imported ${added === 1 ? 'task' : 'tasks'}`, 'success');
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-10 space-y-12">
      <header>
        <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
          Settings
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Shape your timer rhythm, audio cues, appearance, and external assistant connections.
        </p>
      </header>

      {/* Timer Durations */}
      <section className="pt-6 border-t border-hairline">
        <h2 className="font-display text-xl font-medium text-ink mb-5">Timer durations</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <label className="block">
            <span className="text-xs text-ink-muted block mb-1.5">Focus (min)</span>
            <input
              type="number"
              min={1}
              max={120}
              value={settings.focusMinutes}
              onChange={(e) =>
                void updateCoreSettings({ focusMinutes: Number(e.target.value) || 25 })
              }
              className="w-full h-10 px-3 font-mono text-sm tabular-nums bg-surface border border-hairline rounded-lg text-ink focus:outline-none focus:border-focus"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-muted block mb-1.5">Short break</span>
            <input
              type="number"
              min={1}
              max={60}
              value={settings.shortBreakMinutes}
              onChange={(e) =>
                void updateCoreSettings({ shortBreakMinutes: Number(e.target.value) || 5 })
              }
              className="w-full h-10 px-3 font-mono text-sm tabular-nums bg-surface border border-hairline rounded-lg text-ink focus:outline-none focus:border-focus"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-muted block mb-1.5">Long break</span>
            <input
              type="number"
              min={1}
              max={60}
              value={settings.longBreakMinutes}
              onChange={(e) =>
                void updateCoreSettings({ longBreakMinutes: Number(e.target.value) || 15 })
              }
              className="w-full h-10 px-3 font-mono text-sm tabular-nums bg-surface border border-hairline rounded-lg text-ink focus:outline-none focus:border-focus"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-muted block mb-1.5">Sessions / cycle</span>
            <input
              type="number"
              min={2}
              max={10}
              value={settings.longBreakInterval}
              onChange={(e) =>
                void updateCoreSettings({ longBreakInterval: Number(e.target.value) || 4 })
              }
              className="w-full h-10 px-3 font-mono text-sm tabular-nums bg-surface border border-hairline rounded-lg text-ink focus:outline-none focus:border-focus"
            />
          </label>
        </div>

        <div className="mt-6 space-y-3.5">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm text-ink">Auto-start breaks</div>
              <div className="text-xs text-ink-muted">
                Begin your break countdown automatically after a focus session ends.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoStartBreaks}
              onChange={(e) => void updateCoreSettings({ autoStartBreaks: e.target.checked })}
              className="accent-focus w-4 h-4 cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm text-ink">Auto-start focus sessions</div>
              <div className="text-xs text-ink-muted">
                Resume focusing immediately when a break concludes.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoStartFocus}
              onChange={(e) => void updateCoreSettings({ autoStartFocus: e.target.checked })}
              className="accent-focus w-4 h-4 cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm text-ink">Play ambient sound only while focusing</div>
              <div className="text-xs text-ink-muted">
                Automatically pause rain, brown noise, and wind during breaks or when paused.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.ambientAutoPlay}
              onChange={(e) => void updateCoreSettings({ ambientAutoPlay: e.target.checked })}
              className="accent-focus w-4 h-4 cursor-pointer shrink-0"
            />
          </label>
        </div>
      </section>

      {/* Audio & Chime Cues */}
      <section className="pt-8 border-t border-hairline">
        <div className="flex items-center justify-between gap-4 mb-5">
          <h2 className="font-display text-xl font-medium text-ink">Chime cues</h2>
          <button
            type="button"
            onClick={() => audioEngine.playChime(settings.chimeTone, settings.chimeVolume || 0.65)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong transition-colors cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Preview chime</span>
          </button>
        </div>

        <div className="space-y-5">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm text-ink">Play gentle chime when an interval finishes</div>
              <div className="text-xs text-ink-muted">Synthesized locally via Web Audio API.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.chimeEnabled}
              onChange={(e) => void updateCoreSettings({ chimeEnabled: e.target.checked })}
              className="accent-focus w-4 h-4 cursor-pointer shrink-0"
            />
          </label>

          <div>
            <span className="text-xs text-ink-muted block mb-2">Chime tone</span>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-muted border border-hairline">
              {(['bowl', 'bell', 'marimba'] as ChimeTone[]).map((tone) => (
                <button
                  key={tone}
                  type="button"
                  onClick={() => {
                    void updateCoreSettings({ chimeTone: tone });
                    audioEngine.playChime(tone, settings.chimeVolume || 0.65);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    settings.chimeTone === tone
                      ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {TONE_LABELS[tone]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-4 max-w-md">
            <label htmlFor="chime-vol" className="text-xs text-ink-muted w-20 shrink-0">
              Volume
            </label>
            <input
              id="chime-vol"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.chimeVolume}
              onChange={(e) => void updateCoreSettings({ chimeVolume: Number(e.target.value) })}
              className="desk-slider flex-1"
            />
            <span className="font-mono text-xs text-ink-muted tabular-nums w-9 text-right">
              {Math.round(settings.chimeVolume * 100)}%
            </span>
          </div>
        </div>
      </section>

      {/* Appearance */}
      <section className="pt-8 border-t border-hairline">
        <h2 className="font-display text-xl font-medium text-ink mb-4">Appearance</h2>
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-muted border border-hairline">
          {(['light', 'dark', 'system'] as ThemePreference[]).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => void updateTheme(opt)}
              className={`px-4 py-1.5 text-sm font-medium rounded-lg capitalize transition-colors whitespace-nowrap cursor-pointer ${
                settings.theme === opt
                  ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </section>

      {/* Integrations & AI Agent Sync */}
      <section className="pt-8 border-t border-hairline space-y-6">
        <div>
          <h2 className="font-display text-xl font-medium text-ink">
            External sync &amp; agent bridge
          </h2>
          <p className="mt-1.5 text-sm text-ink-muted">
            Connect Stilldesk to your personal assistant, automation flow (n8n, Make, Zapier), or external task list.
          </p>
        </div>

        {/* Outbound Webhook */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <label className="text-sm font-medium text-ink" htmlFor="webhook-url">
              Outbound webhook URL
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
              <input
                type="checkbox"
                checked={webhookEnabled}
                onChange={(e) => setWebhookEnabled(e.target.checked)}
                className="accent-focus w-3.5 h-3.5 cursor-pointer"
              />
              <span>Enabled</span>
            </label>
          </div>
          <input
            id="webhook-url"
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            maxLength={SCHEMA_LIMITS.URL_MAX}
            placeholder="https://hooks.example.com/stilldesk"
            className="w-full h-10 px-3 text-sm bg-surface border border-hairline rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:border-focus"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {ALLOWED_WEBHOOK_EVENTS.map((ev) => (
              <label key={ev} className="inline-flex items-center gap-2.5 text-xs text-ink-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={webhookEvents.includes(ev)}
                  onChange={() => toggleWebhookEvent(ev)}
                  className="accent-focus w-3.5 h-3.5 cursor-pointer"
                />
                <span>{EVENT_LABELS[ev]}</span>
              </label>
            ))}
          </div>

          <label className="block">
            <span className="text-xs text-ink-muted block mb-1.5">
              Optional secret / bearer token (stored only on this browser)
            </span>
            <input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              maxLength={256}
              placeholder="Sent as X-Stilldesk-Secret or Authorization: Bearer"
              className="w-full h-10 px-3 text-sm bg-surface border border-hairline rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:border-focus"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSaveIntegrations()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-focus text-white dark:text-[#101513] hover:bg-focus-hover transition-colors cursor-pointer"
            >
              Save sync settings
            </button>
            <button
              type="button"
              onClick={() => void handleTestWebhook()}
              disabled={testingWebhook}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testingWebhook ? 'Sending…' : 'Test webhook'}</span>
            </button>
            {webhookStatus && (
              <span className={`text-xs ${webhookStatus.ok ? 'text-focus' : 'text-danger'}`}>
                {webhookStatus.text}
              </span>
            )}
          </div>
        </div>

        {/* Inbound Task Feed */}
        <div className="pt-6 border-t border-hairline space-y-3">
          <div className="flex items-center justify-between gap-4">
            <label className="text-sm font-medium text-ink" htmlFor="feed-url">
              Inbound JSON task feed URL
            </label>
            {settings.lastSyncedAt && (
              <span className="text-xs text-ink-faint font-mono tabular-nums">
                Last sync {new Date(settings.lastSyncedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
          </div>
          <input
            id="feed-url"
            type="url"
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
            maxLength={SCHEMA_LIMITS.URL_MAX}
            placeholder="https://assistant.example.com/tasks.json"
            className="w-full h-10 px-3 text-sm bg-surface border border-hairline rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:border-focus"
          />
          <p className="text-xs text-ink-faint">
            Accepts a JSON array or <code className="font-mono">{'{ "tasks": [{ "id", "title", "estimatedPomodoros", "completed" }] }'}</code>. Tasks match by <code className="font-mono">id</code> to avoid duplicates.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSyncFeedNow()}
              disabled={syncingFeed}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingFeed ? 'animate-spin' : ''}`} />
              <span>{syncingFeed ? 'Syncing…' : 'Sync now'}</span>
            </button>
            {feedStatus && (
              <span className={`text-xs ${feedStatus.ok ? 'text-focus' : 'text-danger'}`}>
                {feedStatus.text}
              </span>
            )}
          </div>
        </div>

        {/* Markdown / JSON Handoff */}
        <div className="pt-6 border-t border-hairline space-y-3">
          <div className="text-sm font-medium text-ink">Quick import &amp; export for assistants</div>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={4}
            placeholder={'- [ ] Outline chapter 3 ~2\n- [ ] Review pull requests ~1\nOr paste a JSON task array...'}
            aria-label="Paste Markdown or JSON tasks"
            className="w-full p-3 text-xs font-mono leading-relaxed bg-surface border border-hairline rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:border-focus"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleImportPaste()}
              disabled={!importText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import tasks</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportDigestJson(tasks, sessions, settings.scratchpad, {
                  currentStreak: effectiveStreak,
                  bestStreak: settings.bestStreak,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON digest</span>
            </button>
            <button
              type="button"
              onClick={() => exportSessionsCsv(sessions)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export sessions CSV</span>
            </button>
          </div>
          {importStatus && <p className="text-xs text-ink-muted">{importStatus}</p>}
        </div>
      </section>

      {/* Account & Cloud Sync */}
      <section className="pt-8 border-t border-hairline pb-8">
        <h2 className="font-display text-xl font-medium text-ink mb-4">Account &amp; cloud sync</h2>
        {user ? (
          <div className="flex flex-wrap items-center justify-between gap-4 py-4 px-5 rounded-xl bg-surface border border-hairline">
            <div className="flex items-center gap-3 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account avatar'}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover shrink-0 border border-hairline"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-focus-soft text-focus flex items-center justify-center text-sm font-medium shrink-0">
                  {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink truncate">
                  {user.displayName || 'Signed in'}
                </div>
                <div className="text-xs text-ink-muted truncate">
                  {user.email} · Synced to cloud
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={authBusy}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-surface text-ink hover:border-hairline-strong transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign out
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 py-4 px-5 rounded-xl bg-surface border border-hairline">
              <div>
                <div className="text-sm font-medium text-ink">Local browser desk</div>
                <div className="text-xs text-ink-muted mt-0.5">
                  Sign in with Google to sync tasks, streaks, notes, and settings across devices.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-focus text-white dark:text-[#101513] hover:bg-focus-hover transition-colors cursor-pointer whitespace-nowrap"
              >
                {authBusy ? 'Signing in…' : 'Sign in with Google'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              {!confirmClearLocal ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearLocal(true)}
                  className="text-xs text-ink-muted hover:text-danger transition-colors cursor-pointer"
                >
                  Clear local browser data
                </button>
              ) : (
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-danger">Remove local tasks, notes, and sessions?</span>
                  <button
                    type="button"
                    onClick={() => {
                      clearLocalGuestData();
                      setConfirmClearLocal(false);
                    }}
                    className="font-medium text-danger hover:underline cursor-pointer"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearLocal(false)}
                    className="text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

import type { FocusSession, TaskItem, WebhookEventName } from './types';
import { clampNumber, SCHEMA_LIMITS } from './types';

const SECRET_STORAGE_KEY = 'stilldesk_local_webhook_secret';

export function getLocalWebhookSecret(): string {
  try {
    return localStorage.getItem(SECRET_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setLocalWebhookSecret(secret: string): void {
  try {
    const trimmed = secret.trim();
    if (trimmed) {
      localStorage.setItem(SECRET_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(SECRET_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface DispatchWebhookResult {
  ok: boolean;
  status?: number;
  error?: string;
}

export async function dispatchWebhookEvent(
  url: string,
  event: WebhookEventName | 'webhook.test',
  data: Record<string, unknown>,
  overrideSecret?: string,
): Promise<DispatchWebhookResult> {
  if (!url || !SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(url.trim())) {
    return { ok: false, error: 'Webhook URL must begin with https://' };
  }
  const secret = overrideSecret !== undefined ? overrideSecret : getLocalWebhookSecret();
  try {
    const response = await fetch('/api/sync/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: url.trim(),
        secret: secret.trim() || undefined,
        payload: {
          event,
          source: 'stilldesk',
          sentAt: new Date().toISOString(),
          data,
        },
      }),
    });
    const json = (await response.json()) as { ok?: boolean; status?: number; error?: string };
    if (!response.ok || !json.ok) {
      return {
        ok: false,
        status: json.status,
        error: json.error || `Request failed (${response.status}).`,
      };
    }
    return { ok: true, status: json.status };
  } catch {
    return { ok: false, error: 'Network error while reaching sync proxy.' };
  }
}

export interface ImportedTaskCandidate {
  title: string;
  estimatedPomodoros: number;
  completed: boolean;
  externalId: string;
}

export async function fetchExternalTaskFeed(
  url: string,
  overrideSecret?: string,
): Promise<{ ok: true; tasks: ImportedTaskCandidate[] } | { ok: false; error: string }> {
  if (!url || !SCHEMA_LIMITS.HTTPS_URL_PATTERN.test(url.trim())) {
    return { ok: false, error: 'Task feed URL must begin with https://' };
  }
  const secret = overrideSecret !== undefined ? overrideSecret : getLocalWebhookSecret();
  try {
    const response = await fetch('/api/sync/feed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: url.trim(),
        secret: secret.trim() || undefined,
      }),
    });
    const json = (await response.json()) as {
      ok?: boolean;
      tasks?: ImportedTaskCandidate[];
      error?: string;
    };
    if (!response.ok || !json.ok || !Array.isArray(json.tasks)) {
      return { ok: false, error: json.error || 'Could not pull tasks from the feed.' };
    }
    return { ok: true, tasks: json.tasks };
  } catch {
    return { ok: false, error: 'Network error while reaching sync proxy.' };
  }
}

/**
 * Parses either a JSON array/object (`{ tasks: [...] }`) or Markdown checklist lines
 * like:
 *   - [ ] Draft project brief ~3
 *   - [x] Reply to lab partner ~1
 *   - Review chapter 4 (2 pomodoros)
 */
export function parseImportedTasks(raw: string): ImportedTaskCandidate[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { tasks?: unknown }).tasks)
          ? (parsed as { tasks: unknown[] }).tasks
          : [];
      const out: ImportedTaskCandidate[] = [];
      for (let i = 0; i < Math.min(list.length, 50); i++) {
        const item = list[i];
        if (typeof item === 'string') {
          const title = item.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX);
          if (title) {
            out.push({
              title,
              estimatedPomodoros: 1,
              completed: false,
              externalId: `imp_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 64)}`,
            });
          }
          continue;
        }
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const rawTitle =
          typeof obj.title === 'string'
            ? obj.title
            : typeof obj.text === 'string'
              ? obj.text
              : typeof obj.name === 'string'
                ? obj.name
                : '';
        const title = rawTitle.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX);
        if (!title) continue;
        const est = clampNumber(
          Number(obj.estimatedPomodoros ?? obj.estimate ?? obj.pomodoros ?? 1),
          SCHEMA_LIMITS.ESTIMATE_MIN,
          SCHEMA_LIMITS.ESTIMATE_MAX,
          1,
        );
        const rawId = obj.externalId ?? obj.id;
        const externalId = (typeof rawId === 'string' || typeof rawId === 'number'
          ? String(rawId)
          : `imp_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 64)}`
        ).slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX);
        out.push({
          title,
          estimatedPomodoros: Math.round(est),
          completed: Boolean(obj.completed ?? obj.done ?? false),
          externalId,
        });
      }
      return out;
    } catch {
      // Fall through to markdown line parsing
    }
  }

  const lines = trimmed.split(/\r?\n/);
  const out: ImportedTaskCandidate[] = [];
  for (let i = 0; i < Math.min(lines.length, 50); i++) {
    let line = lines[i].trim();
    if (!line) continue;

    let completed = false;
    const checkboxMatch = line.match(/^[-*]\s*\[([ xX])\]\s+(.+)$/);
    if (checkboxMatch) {
      completed = checkboxMatch[1].toLowerCase() === 'x';
      line = checkboxMatch[2].trim();
    } else {
      line = line.replace(/^[-*]\s+/, '').trim();
    }

    let estimatedPomodoros = 1;
    const tildeMatch = line.match(/\s*~(\d{1,2})\s*$/);
    if (tildeMatch) {
      estimatedPomodoros = clampNumber(Number(tildeMatch[1]), 1, SCHEMA_LIMITS.ESTIMATE_MAX, 1);
      line = line.slice(0, tildeMatch.index).trim();
    } else {
      const parenMatch = line.match(/\s*\((\d{1,2})\s*(?:p|pomo|pomos|pomodoros?)?\)\s*$/i);
      if (parenMatch) {
        estimatedPomodoros = clampNumber(Number(parenMatch[1]), 1, SCHEMA_LIMITS.ESTIMATE_MAX, 1);
        line = line.slice(0, parenMatch.index).trim();
      }
    }

    const title = line.slice(0, SCHEMA_LIMITS.TITLE_MAX);
    if (!title) continue;
    out.push({
      title,
      estimatedPomodoros: Math.round(estimatedPomodoros),
      completed,
      externalId: `md_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 64)}`,
    });
  }
  return out;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportDigestJson(
  tasks: TaskItem[],
  sessions: FocusSession[],
  scratchpad: string,
  streak: { currentStreak: number; bestStreak: number },
): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    source: 'stilldesk',
    streak,
    scratchpad,
    tasks: tasks.map((t) => ({
      id: t.externalId || t.id,
      title: t.title,
      completed: t.completed,
      completedPomodoros: t.completedPomodoros,
      estimatedPomodoros: t.estimatedPomodoros,
      source: t.source,
    })),
    sessions: sessions.map((s) => ({
      dateKey: s.dateKey,
      taskTitle: s.taskTitle,
      durationMinutes: s.durationMinutes,
      completedAt: new Date(s.completedAtMs).toISOString(),
    })),
  };
  downloadTextFile(
    `stilldesk-export-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSessionsCsv(sessions: FocusSession[]): void {
  const header = ['Date', 'Task', 'Duration (min)', 'Completed At'];
  const rows = sessions.map((s) => [
    s.dateKey,
    s.taskTitle || 'Unassigned focus',
    s.durationMinutes,
    new Date(s.completedAtMs).toISOString(),
  ]);
  const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadTextFile(
    `stilldesk-sessions-${new Date().toISOString().slice(0, 10)}.csv`,
    csv,
    'text/csv;charset=utf-8',
  );
}

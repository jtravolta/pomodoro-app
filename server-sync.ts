import dns from 'node:dns/promises';
import net from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_BODY_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 8000;

function isPrivateIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIp(normalized.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

async function validateExternalHttpsUrl(rawUrl: unknown): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0 || rawUrl.length > 500) {
    return { ok: false, error: 'Please provide a valid HTTPS URL (max 500 characters).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'The URL format is invalid.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS URLs are allowed for external sync.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs cannot contain embedded credentials.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Local or internal hostnames are not permitted.' };
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    return { ok: false, error: 'Private or loopback IP addresses are not permitted.' };
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0) {
      return { ok: false, error: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        return { ok: false, error: 'Target host resolves to a restricted network address.' };
      }
    }
  } catch {
    return { ok: false, error: 'Unable to resolve the target hostname.' };
  }
  return { ok: true, url: parsed };
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        const parsed = text ? JSON.parse(text) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Expected a JSON object body.'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

async function readBoundedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('Remote response exceeded the 512 KB limit.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

interface FeedTaskNormalized {
  externalId: string;
  title: string;
  estimatedPomodoros: number;
  completed: boolean;
}

function normalizeFeedTasks(raw: unknown): FeedTaskNormalized[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { tasks?: unknown }).tasks)
      ? (raw as { tasks: unknown[] }).tasks
      : [];

  const result: FeedTaskNormalized[] = [];
  for (let i = 0; i < Math.min(list.length, 50); i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawTitle = typeof obj.title === 'string' ? obj.title : typeof obj.text === 'string' ? obj.text : typeof obj.name === 'string' ? obj.name : '';
    const title = rawTitle.trim().slice(0, 200);
    if (!title) continue;

    const rawId = obj.id ?? obj.externalId;
    const externalId = (typeof rawId === 'string' || typeof rawId === 'number'
      ? String(rawId)
      : `feed_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 64)}_${i}`
    ).slice(0, 128);

    const estCandidate = Number(obj.estimatedPomodoros ?? obj.estimate ?? obj.pomodoros ?? 1);
    const estimatedPomodoros = Number.isFinite(estCandidate)
      ? Math.max(1, Math.min(50, Math.round(estCandidate)))
      : 1;

    const completed = Boolean(obj.completed ?? obj.done ?? false);
    result.push({ externalId, title, estimatedPomodoros, completed });
  }
  return result;
}

export async function handleSyncWebhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' });
    return;
  }

  const check = await validateExternalHttpsUrl(body.url);
  if (!check.ok) {
    sendJson(res, 400, { ok: false, error: check.error });
    return;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Stilldesk-Webhook/1.0',
  };
  if (typeof body.secret === 'string' && body.secret.trim().length > 0 && body.secret.length <= 256) {
    headers['X-Stilldesk-Secret'] = body.secret.trim();
  }

  const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

  try {
    const response = await fetch(check.url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    sendJson(res, response.ok ? 200 : 502, {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      error: response.ok ? undefined : `Remote endpoint returned HTTP ${response.status}.`,
    });
  } catch (err) {
    const message = err instanceof Error && err.name === 'TimeoutError'
      ? 'Webhook request timed out after 8 seconds.'
      : 'Could not reach the webhook endpoint.';
    sendJson(res, 502, { ok: false, error: message });
  }
}

export async function handleSyncFeed(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Invalid request.' });
    return;
  }

  const check = await validateExternalHttpsUrl(body.url);
  if (!check.ok) {
    sendJson(res, 400, { ok: false, error: check.error });
    return;
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Stilldesk-Feed/1.0',
  };
  if (typeof body.secret === 'string' && body.secret.trim().length > 0 && body.secret.length <= 256) {
    headers['Authorization'] = `Bearer ${body.secret.trim()}`;
  }

  try {
    const response = await fetch(check.url.toString(), {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      sendJson(res, 502, { ok: false, error: `Task feed returned HTTP ${response.status}.` });
      return;
    }

    const text = await readBoundedText(response);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      sendJson(res, 502, { ok: false, error: 'Task feed did not return valid JSON.' });
      return;
    }

    const tasks = normalizeFeedTasks(parsed);
    sendJson(res, 200, { ok: true, tasks });
  } catch (err) {
    const message = err instanceof Error && err.name === 'TimeoutError'
      ? 'Task feed timed out after 8 seconds.'
      : err instanceof Error && err.message.includes('512 KB')
        ? err.message
        : 'Could not fetch the task feed.';
    sendJson(res, 502, { ok: false, error: message });
  }
}

export function syncApiMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath === '/api/sync/webhook') {
    void handleSyncWebhook(req, res);
    return;
  }
  if (urlPath === '/api/sync/feed') {
    void handleSyncFeed(req, res);
    return;
  }
  next();
}

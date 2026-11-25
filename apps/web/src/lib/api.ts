export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api<T = unknown>(
  url: string,
  options?: { method?: string; body?: unknown; isFormData?: boolean }
): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;

  if (options?.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
  }

  const resp = await fetch(url, {
    method: options?.method || 'GET',
    headers,
    body,
    credentials: 'include',
  });

  const text = await resp.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: text || resp.statusText };
  }

  if (!resp.ok) {
    const msg =
      typeof parsed.error === 'string'
        ? parsed.error
        : parsed.error
          ? JSON.stringify(parsed.error)
          : `Request failed (${resp.status})`;
    throw new ApiError(msg, resp.status, parsed);
  }
  return parsed as T;
}

export function formatTimecode(seconds: number | null | undefined, fps = 25): string {
  if (seconds == null || Number.isNaN(seconds)) return '00:00:00:00';
  const total = Math.max(0, seconds);
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = Math.floor(total % 60);
  const ff = Math.floor((total - Math.floor(total)) * fps);
  return [hh, mm, ss, ff].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatShortTime(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return '00:00';
  const total = Math.max(0, Math.floor(seconds));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function statusColor(status: string): string {
  const s = (status || '').toLowerCase();
  if (['approved', 'published', 'verified', 'backed_up', 'completed', 'done', 'resolved'].includes(s)) {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  }
  if (['awaiting_review', 'in_review', 'editing', 'in_progress', 'running', 'generating', 'scheduled', 'addressed'].includes(s)) {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }
  if (['revisions_required', 'changes_requested', 'failed', 'blocked', 'rejected', 'missing_items', 'reopened'].includes(s)) {
    return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  }
  if (['suggested', 'queued', 'assigned', 'footage_received', 'ready_to_publish'].includes(s)) {
    return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  }
  return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
}

export function prettyStatus(status: string): string {
  return (status || '').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

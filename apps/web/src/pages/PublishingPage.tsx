import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ExternalLink, Plus, RotateCw, Send } from 'lucide-react';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser } from '../lib/types';

export function PublishingPage({ user }: { user: AuthUser }) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [ready, setReady] = useState<Array<Record<string, unknown>>>([]);
  const [accounts, setAccounts] = useState<Array<Record<string, unknown>>>([]);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [form, setForm] = useState({
    deliverable_id: '',
    video_version_id: '',
    publishing_account_id: '',
    platform: 'youtube',
    publish_mode: 'manual',
    scheduled_for: new Date(Date.now() + 86400_000).toISOString().slice(0, 16),
    title: '',
    description: '',
    manual_instructions: '',
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canPublish = hasRole(user, ['admin', 'producer', 'publisher']);

  async function load() {
    const [cal, acc] = await Promise.all([
      api<{ items: Array<Record<string, unknown>>; readyToSchedule: Array<Record<string, unknown>> }>('/api/publishing/calendar'),
      api<{ accounts: Array<Record<string, unknown>> }>('/api/publishing/accounts'),
    ]);
    setItems(cal.items);
    setReady(cal.readyToSchedule);
    setAccounts(acc.accounts);
    if (!form.publishing_account_id && acc.accounts[0]) {
      setForm((f) => ({
        ...f,
        publishing_account_id: acc.accounts[0].id as string,
        platform: acc.accounts[0].platform as string,
      }));
    }
    if (!form.deliverable_id && cal.readyToSchedule[0]) {
      setForm((f) => ({
        ...f,
        deliverable_id: cal.readyToSchedule[0].deliverable_id as string,
        video_version_id: cal.readyToSchedule[0].approved_version_id as string,
        title: cal.readyToSchedule[0].title as string,
      }));
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function schedulePost(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await api('/api/publishing/schedule', {
        method: 'POST',
        body: {
          ...form,
          scheduled_for: new Date(form.scheduled_for).toISOString(),
        },
      });
      playTone('success');
      setScheduleOpen(false);
      setMsg('Approved deliverable scheduled on Publishing Calendar!');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Scheduling blocked');
    }
  }

  async function confirmManualPublish(id: string) {
    const url = window.prompt('Enter the verified live published post URL (e.g. https://youtube.com/watch?v=...):');
    if (!url) return;
    setErr('');
    try {
      await api(`/api/publishing/${id}/confirm-manual`, {
        method: 'POST',
        body: { published_url: url.trim() },
      });
      playTone('milestone');
      setMsg('Publication recorded with live URL!');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Confirmation failed');
    }
  }

  async function attemptDirectApi(id: string) {
    setErr('');
    try {
      await api(`/api/publishing/${id}/execute-api`, { method: 'POST' });
      load();
    } catch (ex) {
      playTone('error');
      setErr(ex instanceof Error ? ex.message : 'Direct API publish failed');
      load();
    }
  }

  return (
    <div className="space-y-4 max-w-[1550px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-display uppercase tracking-widest text-emerald-400 font-bold">
            Cross-Platform Distribution · Approved Versions Only
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Publishing Calendar</h1>
        </div>
        {canPublish && (
          <button
            onClick={() => setScheduleOpen((o) => !o)}
            className="px-3.5 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-display font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Schedule Approved Cut
          </button>
        )}
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">{err}</div>}

      {scheduleOpen && (
        <form onSubmit={schedulePost} className="hud-card p-4 border-t-2 border-t-emerald-400 space-y-3 text-xs">
          {ready.length === 0 ? (
            <div className="text-amber-300">
              No approved video versions available yet. Approve a long-form version in Reviews or a short-form clip in Clip Factory first.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={form.deliverable_id}
                onChange={(e) => {
                  const chosen = ready.find((r) => r.deliverable_id === e.target.value);
                  if (chosen) {
                    setForm({
                      ...form,
                      deliverable_id: chosen.deliverable_id as string,
                      video_version_id: chosen.approved_version_id as string,
                      title: chosen.title as string,
                    });
                  }
                }}
                className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
              >
                {ready.map((r) => (
                  <option key={r.deliverable_id as string} value={r.deliverable_id as string}>
                    {r.episode_code as string} · {r.title as string} (Approved V{r.version_number as number})
                  </option>
                ))}
              </select>
              <select
                value={form.publishing_account_id}
                onChange={(e) => {
                  const acc = accounts.find((a) => a.id === e.target.value);
                  setForm({
                    ...form,
                    publishing_account_id: e.target.value,
                    platform: (acc?.platform as string) || 'youtube',
                  });
                }}
                className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
              >
                {accounts.map((a) => (
                  <option key={a.id as string} value={a.id as string}>
                    {a.account_name as string} ({prettyStatus(a.auth_mode as string)})
                  </option>
                ))}
              </select>
              <input
                type="datetime-local"
                value={form.scheduled_for}
                onChange={(e) => setForm({ ...form, scheduled_for: e.target.value })}
                className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
              />
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Platform Release Title"
                className="md:col-span-2 px-3 py-2 rounded bg-[#070A12] border border-slate-700"
              />
              <select value={form.publish_mode} onChange={(e) => setForm({ ...form, publish_mode: e.target.value })} className="px-3 py-2 rounded bg-[#070A12] border border-slate-700">
                <option value="manual">Manual Publish Workflow (Verified URL)</option>
                <option value="direct_api">Direct Platform API (Requires OAuth)</option>
              </select>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Platform description / caption / hashtags..."
                className="md:col-span-3 px-3 py-2 rounded bg-[#070A12] border border-slate-700"
              />
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setScheduleOpen(false)} className="px-3 py-1.5 rounded bg-slate-800 cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-emerald-400 text-[#070A12] font-bold cursor-pointer">Schedule Release</button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Scheduled & Published Releases */}
      <div className="space-y-2.5">
        {items.map((it) => (
          <div
            key={it.id as string}
            className="hud-card p-4 flex flex-wrap items-center justify-between gap-3"
            style={{ borderLeftColor: it.brand_color as string, borderLeftWidth: '3px' }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono-tc text-xs font-bold" style={{ color: it.brand_color as string }}>
                  {it.episode_code as string}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-display uppercase text-slate-200">
                  {prettyStatus(it.platform as string)}
                </span>
                <span className="text-sm font-semibold text-white">{it.title as string}</span>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(it.status as string)}`}>
                  {prettyStatus(it.status as string)}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1 font-mono-tc">
                {it.account_name as string} · Approved V{it.version_number as number} · Scheduled {new Date(it.scheduled_for as string).toLocaleString()}
              </div>
              {Boolean(it.export_file_path) && (
                <div className="text-[11px] font-mono-tc text-slate-500 mt-0.5">Export File: {String(it.export_file_path)}</div>
              )}
              {Boolean(it.last_error) && (
                <div className="text-xs text-rose-300 mt-1">{String(it.last_error)}</div>
              )}
              {Boolean(it.published_url) && (
                <a
                  href={it.published_url as string}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-sky-400 hover:underline inline-flex items-center gap-1 mt-1"
                >
                  {it.published_url as string} <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {canPublish && it.status !== 'published' && (
              <div className="flex items-center gap-2">
                {it.status === 'failed' && (
                  <button
                    onClick={async () => {
                      await api(`/api/publishing/${it.id}/retry`, { method: 'POST' });
                      load();
                    }}
                    className="px-2.5 py-1.5 rounded bg-amber-500/20 text-amber-300 text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Retry
                  </button>
                )}
                {it.publish_mode === 'direct_api' && (
                  <button
                    onClick={() => attemptDirectApi(it.id as string)}
                    className="px-2.5 py-1.5 rounded bg-sky-500/20 text-sky-300 text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> Push via API
                  </button>
                )}
                <button
                  onClick={() => confirmManualPublish(it.id as string)}
                  className="px-3 py-1.5 rounded bg-emerald-400 text-[#070A12] font-bold text-xs flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Live URL
                </button>
              </div>
            )}
          </div>
        ))}
        {items.length === 0 && (
          <div className="hud-card p-10 text-center text-xs text-slate-400">
            <Calendar className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            Publishing calendar is clear. Approve a video version or short-form clip to schedule it here.
          </div>
        )}
      </div>
    </div>
  );
}

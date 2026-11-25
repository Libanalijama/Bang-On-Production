import React, { useEffect, useState } from 'react';
import { BarChart3, Flame, Plus, RefreshCw, Trophy, X } from 'lucide-react';
import { Select } from '../components/Select';
import { api, prettyStatus } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser } from '../lib/types';

export function AnalyticsPage({ user }: { user: AuthUser }) {
  const [win, setWin] = useState('latest');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [snapOpen, setSnapOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [form, setForm] = useState({
    published_post_id: '',
    window_label: '24h',
    views: '',
    ctr_pct: '',
    retention_pct: '',
    watch_time_minutes: '',
    likes: '',
    estimated_revenue_pence: '',
  });

  async function load() {
    const res = await api<Record<string, unknown>>(`/api/analytics?window=${win}`);
    setData(res);
    const posts = (res.posts as Array<{ id: string }>) || [];
    if (!form.published_post_id && posts[0]) {
      setForm((f) => ({ ...f, published_post_id: posts[0].id }));
    }
  }

  useEffect(() => {
    load();
  }, [win]);

  async function syncFromApis() {
    setSyncing(true);
    setErr('');
    setMsg('');
    try {
      const res = await api<{ synced: number }>('/api/analytics/sync', { method: 'POST' });
      playTone('success');
      setMsg(`Synced live analytics for ${res.synced} published post(s).`);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Sync unavailable');
    } finally {
      setSyncing(false);
    }
  }

  async function submitSnapshot(e: React.FormEvent) {
    e.preventDefault();
    const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s));
    await api('/api/analytics/snapshots', {
      method: 'POST',
      body: {
        published_post_id: form.published_post_id,
        window_label: form.window_label,
        source: 'manual_import',
        views: numOrNull(form.views),
        ctr_pct: numOrNull(form.ctr_pct),
        retention_pct: numOrNull(form.retention_pct),
        watch_time_minutes: numOrNull(form.watch_time_minutes),
        likes: numOrNull(form.likes),
        estimated_revenue_pence: numOrNull(form.estimated_revenue_pence),
      },
    });
    playTone('success');
    setSnapOpen(false);
    load();
  }

  if (!data) return <div className="p-6 text-xs text-slate-400">Loading analytics...</div>;

  const summary = data.summary as Record<string, number | null>;
  const posts = (data.posts as Array<Record<string, unknown>>) || [];
  const streaks = data.streaks as { currentWeeklyStreak: number; longestWeeklyStreak: number };
  const records = data.records as { topViewedPost: { deliverable_title: string; views: number } | null };

  const fmtVal = (v: number | null, suffix = '') => (v == null ? '—' : `${v.toLocaleString()}${suffix}`);

  return (
    <div className="space-y-5 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Analytics</h1>
          <p className="text-xs text-slate-400 mt-0.5">Real performance metrics across published releases</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-[#101726] p-1 rounded-xl border border-white/[0.08]">
            {(['latest', '24h', '7d', '30d', '90d'] as const).map((w) => (
              <button
                key={w}
                onClick={() => setWin(w)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono-tc uppercase cursor-pointer ${
                  win === w ? 'bg-sky-400 text-[#070A12] font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
          {hasRole(user, ['admin', 'producer', 'publisher']) && (
            <>
              <button
                disabled={syncing}
                onClick={syncFromApis}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${syncing ? 'animate-spin' : ''}`} />
                Sync APIs
              </button>
              {posts.length > 0 && (
                <button
                  onClick={() => setSnapOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Snapshot
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {msg && <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200">{err}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="hud-card p-5">
          <div className="text-xs text-slate-400">Total Views</div>
          <div className="font-display text-2xl font-bold text-white mt-1">{fmtVal(summary.totalViews)}</div>
        </div>
        <div className="hud-card p-5">
          <div className="text-xs text-slate-400">Average CTR</div>
          <div className="font-display text-2xl font-bold text-white mt-1">{fmtVal(summary.avgCtrPct, '%')}</div>
        </div>
        <div className="hud-card p-5">
          <div className="text-xs text-slate-400">Avg Retention</div>
          <div className="font-display text-2xl font-bold text-white mt-1">{fmtVal(summary.avgRetentionPct, '%')}</div>
        </div>
        <div className="hud-card p-5">
          <div className="text-xs text-slate-400">Publishing Streak</div>
          <div className="font-display text-2xl font-bold text-white mt-1 flex items-center gap-2">
            <Flame className="w-5 h-5 text-amber-400" /> {streaks.currentWeeklyStreak} wk
          </div>
        </div>
      </div>

      {records.topViewedPost && (
        <div className="hud-card p-4 flex items-center gap-3">
          <Trophy className="w-5 h-5 text-amber-400" />
          <div className="text-xs text-slate-300">
            Top Release: <strong className="text-white">{records.topViewedPost.deliverable_title}</strong> ({records.topViewedPost.views.toLocaleString()} views)
          </div>
        </div>
      )}

      <div className="hud-card overflow-x-auto">
        {posts.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            <BarChart3 className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No published content yet. Once an episode or clip is published, connect YouTube in <strong>Publishing → Connect Channels</strong> or log a snapshot to track performance.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] text-slate-400">
                <th className="p-3.5 text-left font-medium">Release</th>
                <th className="p-3.5 text-left font-medium">Platform</th>
                <th className="p-3.5 text-right font-medium">Views</th>
                <th className="p-3.5 text-right font-medium">CTR</th>
                <th className="p-3.5 text-right font-medium">Retention</th>
                <th className="p-3.5 text-right font-medium">Outlier</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => {
                const snap = p.snapshot as Record<string, number | null> | null;
                return (
                  <tr key={p.id as string} className="border-b border-white/[0.05]">
                    <td className="p-3.5">
                      <div className="font-medium text-white">{p.deliverable_title as string}</div>
                      <div className="text-[11px] text-slate-400">{p.episode_code as string} · {p.show_title as string}</div>
                    </td>
                    <td className="p-3.5 text-slate-300">{prettyStatus(p.platform as string)}</td>
                    <td className="p-3.5 text-right font-mono-tc text-white">{snap?.views != null ? snap.views.toLocaleString() : '—'}</td>
                    <td className="p-3.5 text-right font-mono-tc text-emerald-300">{snap?.ctr_pct != null ? `${snap.ctr_pct}%` : '—'}</td>
                    <td className="p-3.5 text-right font-mono-tc text-sky-300">{snap?.retention_pct != null ? `${snap.retention_pct}%` : '—'}</td>
                    <td className="p-3.5 text-right font-mono-tc text-amber-300">{p.outlierScore != null ? `${p.outlierScore}x` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {snapOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={submitSnapshot} className="w-full max-w-md rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-3 text-xs dropdown-pop">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white">Log Analytics Snapshot</h2>
              <button type="button" onClick={() => setSnapOpen(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <Select
              value={form.published_post_id}
              onChange={(v) => setForm({ ...form, published_post_id: v })}
              className="w-full"
              options={posts.map((p) => ({ value: p.id as string, label: `${p.episode_code} · ${p.deliverable_title}` }))}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <Select
                value={form.window_label}
                onChange={(v) => setForm({ ...form, window_label: v })}
                className="w-full"
                options={['24h', '7d', '30d', '90d', 'latest'].map((w) => ({ value: w, label: w }))}
              />
              <input type="number" placeholder="Views" value={form.views} onChange={(e) => setForm({ ...form, views: e.target.value })} className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input type="number" step="0.1" placeholder="CTR %" value={form.ctr_pct} onChange={(e) => setForm({ ...form, ctr_pct: e.target.value })} className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input type="number" step="0.1" placeholder="Retention %" value={form.retention_pct} onChange={(e) => setForm({ ...form, retention_pct: e.target.value })} className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input type="number" placeholder="Watch Mins" value={form.watch_time_minutes} onChange={(e) => setForm({ ...form, watch_time_minutes: e.target.value })} className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input type="number" placeholder="Likes" value={form.likes} onChange={(e) => setForm({ ...form, likes: e.target.value })} className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSnapOpen(false)} className="px-3.5 py-2 rounded-lg bg-white/[0.06] cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-400 text-[#070A12] font-semibold cursor-pointer">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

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

  if (!data) return <div className="p-6 text-[13px] text-[#85858B]">Loading analytics...</div>;

  const summary = data.summary as Record<string, number | null>;
  const posts = (data.posts as Array<Record<string, unknown>>) || [];
  const streaks = data.streaks as { currentWeeklyStreak: number; longestWeeklyStreak: number };
  const records = data.records as { topViewedPost: { deliverable_title: string; views: number } | null };

  const fmtVal = (v: number | null, suffix = '') => (v == null ? '—' : `${v.toLocaleString()}${suffix}`);

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto page-enter">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">Analytics</h1>
          <p className="text-[13px] text-[#A1A1A6] mt-1">Real performance metrics across published releases</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-0.5 bg-[#19191B] p-1 rounded-lg border border-[rgba(237,237,237,0.08)]">
            {(['latest', '24h', '7d', '30d', '90d'] as const).map((w) => (
              <button
                key={w}
                onClick={() => setWin(w)}
                className={`h-7 px-2.5 rounded-md text-[12px] font-mono-tc cursor-pointer transition-colors ${
                  win === w ? 'nav-active text-[#EDEDED]' : 'text-[#85858B] hover:text-[#EDEDED]'
                }`}
              >
                {w === 'latest' ? 'Latest' : w}
              </button>
            ))}
          </div>
          {hasRole(user, ['admin', 'producer', 'publisher']) && (
            <>
              <button
                disabled={syncing}
                onClick={syncFromApis}
                className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#85858B] ${syncing ? 'animate-spin' : ''}`} strokeWidth={1.5} />
                Sync APIs
              </button>
              {posts.length > 0 && (
                <button
                  onClick={() => setSnapOpen(true)}
                  className="h-9 px-4 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} /> Add snapshot
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {msg && <div className="px-4 py-2.5 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[12px] text-[#EDEDED]">{msg}</div>}
      {err && <div className="px-4 py-2.5 rounded-lg bg-[#E5A93B]/10 border border-[#E5A93B]/25 text-[12px] text-[#EDEDED]">{err}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="hud-card p-5">
          <div className="text-[13px] text-[#A1A1A6]">Total views</div>
          <div className="text-[28px] font-medium font-mono-tc text-[#EDEDED] tracking-[-0.02em] mt-2">{fmtVal(summary.totalViews)}</div>
        </div>
        <div className="hud-card p-5">
          <div className="text-[13px] text-[#A1A1A6]">Average CTR</div>
          <div className="text-[28px] font-medium font-mono-tc text-[#EDEDED] tracking-[-0.02em] mt-2">{fmtVal(summary.avgCtrPct, '%')}</div>
        </div>
        <div className="hud-card p-5">
          <div className="text-[13px] text-[#A1A1A6]">Average retention</div>
          <div className="text-[28px] font-medium font-mono-tc text-[#EDEDED] tracking-[-0.02em] mt-2">{fmtVal(summary.avgRetentionPct, '%')}</div>
        </div>
        <div className="hud-card p-5">
          <div className="text-[13px] text-[#A1A1A6]">Publishing streak</div>
          <div className="text-[28px] font-medium font-mono-tc text-[#EDEDED] tracking-[-0.02em] mt-2 flex items-center gap-2">
            <Flame className="w-5 h-5 text-[#85858B]" strokeWidth={1.5} /> {streaks.currentWeeklyStreak} wk
          </div>
        </div>
      </div>

      {records.topViewedPost && (
        <div className="hud-card p-4 flex items-center gap-3">
          <Trophy className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
          <div className="text-[13px] text-[#A1A1A6]">
            Top release: <span className="font-medium text-[#EDEDED]">{records.topViewedPost.deliverable_title}</span>{' '}
            <span className="font-mono-tc text-[#85858B]">({records.topViewedPost.views.toLocaleString()} views)</span>
          </div>
        </div>
      )}

      <div className="hud-card overflow-x-auto">
        {posts.length === 0 ? (
          <div className="p-12 text-center text-[13px] text-[#85858B]">
            <BarChart3 className="w-7 h-7 mx-auto mb-2 text-[#606066]" strokeWidth={1.5} />
            No published content yet. Once an episode or clip is published, connect YouTube in{' '}
            <span className="text-[#EDEDED] font-medium">Publishing → Connect channels</span> or log a snapshot to track performance.
          </div>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-[rgba(237,237,237,0.08)] text-[#85858B] text-[12px]">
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
                  <tr key={p.id as string} className="border-b border-[rgba(237,237,237,0.06)] hover:bg-white/[0.015]">
                    <td className="p-3.5">
                      <div className="font-medium text-[#EDEDED]">{p.deliverable_title as string}</div>
                      <div className="text-[11px] text-[#85858B]">{p.episode_code as string} · {p.show_title as string}</div>
                    </td>
                    <td className="p-3.5 text-[#A1A1A6]">{prettyStatus(p.platform as string)}</td>
                    <td className="p-3.5 text-right font-mono-tc text-[#EDEDED]">{snap?.views != null ? snap.views.toLocaleString() : '—'}</td>
                    <td className="p-3.5 text-right font-mono-tc text-[#A1A1A6]">{snap?.ctr_pct != null ? `${snap.ctr_pct}%` : '—'}</td>
                    <td className="p-3.5 text-right font-mono-tc text-[#A1A1A6]">{snap?.retention_pct != null ? `${snap.retention_pct}%` : '—'}</td>
                    <td className="p-3.5 text-right font-mono-tc text-[#EDEDED]">{p.outlierScore != null ? `${p.outlierScore}x` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {snapOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={submitSnapshot} className="w-full max-w-md rounded-xl bg-[#19191B] border border-[rgba(237,237,237,0.12)] p-6 space-y-3 text-[12px] dropdown-pop">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-medium text-[#EDEDED]">Log analytics snapshot</h2>
              <button type="button" onClick={() => setSnapOpen(false)} className="p-1 text-[#85858B] hover:text-[#EDEDED] cursor-pointer"><X className="w-4 h-4" strokeWidth={1.5} /></button>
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
              <input type="number" placeholder="Views" value={form.views} onChange={(e) => setForm({ ...form, views: e.target.value })} className="h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[#EDEDED] placeholder:text-[#606066]" />
              <input type="number" step="0.1" placeholder="CTR %" value={form.ctr_pct} onChange={(e) => setForm({ ...form, ctr_pct: e.target.value })} className="h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[#EDEDED] placeholder:text-[#606066]" />
              <input type="number" step="0.1" placeholder="Retention %" value={form.retention_pct} onChange={(e) => setForm({ ...form, retention_pct: e.target.value })} className="h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[#EDEDED] placeholder:text-[#606066]" />
              <input type="number" placeholder="Watch mins" value={form.watch_time_minutes} onChange={(e) => setForm({ ...form, watch_time_minutes: e.target.value })} className="h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[#EDEDED] placeholder:text-[#606066]" />
              <input type="number" placeholder="Likes" value={form.likes} onChange={(e) => setForm({ ...form, likes: e.target.value })} className="h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[#EDEDED] placeholder:text-[#606066]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSnapOpen(false)} className="h-9 px-4 rounded-lg btn-secondary text-[13px] cursor-pointer">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg btn-primary text-[13px] cursor-pointer">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

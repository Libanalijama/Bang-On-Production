import React, { useEffect, useState } from 'react';
import { BarChart3, Flame, Plus, Trophy } from 'lucide-react';
import { api, prettyStatus } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser } from '../lib/types';

export function AnalyticsPage({ user }: { user: AuthUser }) {
  const [win, setWin] = useState('latest');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [snapOpen, setSnapOpen] = useState(false);
  const [form, setForm] = useState({
    published_post_id: '',
    window_label: '24h',
    views: '',
    impressions: '',
    ctr_pct: '',
    retention_pct: '',
    watch_time_minutes: '',
    likes: '',
    subscribers_gained: '',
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
        impressions: numOrNull(form.impressions),
        ctr_pct: numOrNull(form.ctr_pct),
        retention_pct: numOrNull(form.retention_pct),
        watch_time_minutes: numOrNull(form.watch_time_minutes),
        likes: numOrNull(form.likes),
        subscribers_gained: numOrNull(form.subscribers_gained),
        estimated_revenue_pence: numOrNull(form.estimated_revenue_pence),
      },
    });
    playTone('success');
    setSnapOpen(false);
    load();
  }

  if (!data) return <div className="p-6 text-xs text-slate-400">Loading Analytics...</div>;

  const summary = data.summary as Record<string, number | null>;
  const posts = (data.posts as Array<Record<string, unknown>>) || [];
  const streaks = data.streaks as { currentWeeklyStreak: number; longestWeeklyStreak: number; totalPublishedPosts: number };
  const records = data.records as { topViewedPost: { deliverable_title: string; views: number } | null; highestCtrPost: { deliverable_title: string; ctr_pct: number } | null };

  const fmtVal = (v: number | null, suffix = '') => (v == null ? 'Unavailable' : `${v.toLocaleString()}${suffix}`);

  return (
    <div className="space-y-4 max-w-[1550px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-display uppercase tracking-widest text-amber-400 font-bold">
            Performance Intelligence · Verified Real Metrics Only
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Network Analytics</h1>
        </div>
        <div className="flex items-center gap-2">
          {(['latest', '24h', '7d', '30d', '90d'] as const).map((w) => (
            <button
              key={w}
              onClick={() => setWin(w)}
              className={`px-2.5 py-1.5 rounded text-xs font-mono-tc uppercase cursor-pointer ${
                win === w ? 'bg-sky-400 text-[#070A12] font-bold' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {w}
            </button>
          ))}
          {hasRole(user, ['admin', 'producer', 'publisher']) && posts.length > 0 && (
            <button
              onClick={() => setSnapOpen((o) => !o)}
              className="px-3 py-1.5 rounded-lg bg-emerald-400 text-[#070A12] font-bold text-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Log Snapshot
            </button>
          )}
        </div>
      </div>

      {/* Honest KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="hud-card p-3.5 border-t-2 border-t-sky-400">
          <div className="text-[10px] uppercase text-slate-400">Total Views ({win})</div>
          <div className="font-display text-2xl font-bold text-white mt-1">{fmtVal(summary.totalViews)}</div>
        </div>
        <div className="hud-card p-3.5 border-t-2 border-t-emerald-400">
          <div className="text-[10px] uppercase text-slate-400">Average CTR</div>
          <div className="font-display text-2xl font-bold text-white mt-1">{fmtVal(summary.avgCtrPct, '%')}</div>
        </div>
        <div className="hud-card p-3.5 border-t-2 border-t-violet-400">
          <div className="text-[10px] uppercase text-slate-400">Avg Audience Retention</div>
          <div className="font-display text-2xl font-bold text-white mt-1">{fmtVal(summary.avgRetentionPct, '%')}</div>
        </div>
        <div className="hud-card p-3.5 border-t-2 border-t-amber-400">
          <div className="text-[10px] uppercase text-slate-400">Recorded Revenue</div>
          <div className="font-display text-2xl font-bold text-white mt-1">
            {summary.totalEstimatedRevenuePence == null ? 'Unavailable' : `£${(summary.totalEstimatedRevenuePence / 100).toFixed(2)}`}
          </div>
        </div>
      </div>

      {/* Streaks & Records */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="hud-card p-3.5 flex items-center gap-3">
          <Flame className="w-6 h-6 text-amber-400" />
          <div>
            <div className="text-[10px] uppercase text-slate-400">Publishing Consistency Streak</div>
            <div className="font-display font-bold text-lg text-white">
              {streaks.currentWeeklyStreak} wk current · {streaks.longestWeeklyStreak} wk best
            </div>
          </div>
        </div>
        <div className="hud-card p-3.5 flex items-center gap-3">
          <Trophy className="w-6 h-6 text-emerald-400" />
          <div>
            <div className="text-[10px] uppercase text-slate-400">Top Viewed Release</div>
            <div className="text-xs font-semibold text-white">
              {records.topViewedPost ? `${records.topViewedPost.deliverable_title} (${records.topViewedPost.views.toLocaleString()})` : 'No recorded views yet'}
            </div>
          </div>
        </div>
        <div className="hud-card p-3.5 flex items-center gap-3">
          <BarChart3 className="w-6 h-6 text-sky-400" />
          <div>
            <div className="text-[10px] uppercase text-slate-400">Highest CTR Record</div>
            <div className="text-xs font-semibold text-white">
              {records.highestCtrPost ? `${records.highestCtrPost.deliverable_title} (${records.highestCtrPost.ctr_pct}%)` : 'No CTR data yet'}
            </div>
          </div>
        </div>
      </div>

      {snapOpen && (
        <form onSubmit={submitSnapshot} className="hud-card p-4 grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs border-t-2 border-t-emerald-400">
          <select value={form.published_post_id} onChange={(e) => setForm({ ...form, published_post_id: e.target.value })} className="col-span-2 px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700">
            {posts.map((p) => (
              <option key={p.id as string} value={p.id as string}>{p.episode_code as string} · {p.deliverable_title as string} ({p.platform as string})</option>
            ))}
          </select>
          <select value={form.window_label} onChange={(e) => setForm({ ...form, window_label: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700">
            {['24h', '7d', '30d', '90d', 'latest'].map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
          <input type="number" placeholder="Views (blank=N/A)" value={form.views} onChange={(e) => setForm({ ...form, views: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
          <input type="number" step="0.1" placeholder="CTR %" value={form.ctr_pct} onChange={(e) => setForm({ ...form, ctr_pct: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
          <input type="number" step="0.1" placeholder="Retention %" value={form.retention_pct} onChange={(e) => setForm({ ...form, retention_pct: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
          <input type="number" placeholder="Watch Mins" value={form.watch_time_minutes} onChange={(e) => setForm({ ...form, watch_time_minutes: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
          <input type="number" placeholder="Likes" value={form.likes} onChange={(e) => setForm({ ...form, likes: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
          <input type="number" placeholder="Revenue (pence)" value={form.estimated_revenue_pence} onChange={(e) => setForm({ ...form, estimated_revenue_pence: e.target.value })} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
          <button type="submit" className="px-3 py-1.5 rounded bg-emerald-400 text-[#070A12] font-bold cursor-pointer">Save Snapshot</button>
        </form>
      )}

      {/* Published Content Performance Table */}
      <div className="hud-card overflow-x-auto">
        {posts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <BarChart3 className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No published content recorded yet. Once an approved episode or short-form clip is published, its 24h / 7d / 30d / 90d analytics appear here.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                <th className="p-3 text-left">Release</th>
                <th className="p-3 text-left">Platform</th>
                <th className="p-3 text-right">Views</th>
                <th className="p-3 text-right">CTR</th>
                <th className="p-3 text-right">Retention</th>
                <th className="p-3 text-right">Outlier</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => {
                const snap = p.snapshot as Record<string, number | null> | null;
                return (
                  <tr key={p.id as string} className="border-b border-slate-800/60">
                    <td className="p-3">
                      <div className="font-semibold text-white">{p.deliverable_title as string}</div>
                      <div className="text-[10px] font-mono-tc" style={{ color: p.brand_color as string }}>
                        {p.episode_code as string} · {p.show_title as string}
                      </div>
                    </td>
                    <td className="p-3 text-slate-300">{prettyStatus(p.platform as string)}</td>
                    <td className="p-3 text-right font-mono-tc text-white">{snap?.views != null ? snap.views.toLocaleString() : '—'}</td>
                    <td className="p-3 text-right font-mono-tc text-emerald-300">{snap?.ctr_pct != null ? `${snap.ctr_pct}%` : '—'}</td>
                    <td className="p-3 text-right font-mono-tc text-sky-300">{snap?.retention_pct != null ? `${snap.retention_pct}%` : '—'}</td>
                    <td className="p-3 text-right font-mono-tc text-amber-300">{p.outlierScore != null ? `${p.outlierScore}x` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

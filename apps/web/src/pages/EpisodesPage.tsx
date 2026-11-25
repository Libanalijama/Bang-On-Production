import React, { useEffect, useState } from 'react';
import { Clapperboard, Plus, Search } from 'lucide-react';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface Props {
  user: AuthUser;
  onNavigate: (next: RouteState) => void;
}

export function EpisodesPage({ user, onNavigate }: Props) {
  const [episodes, setEpisodes] = useState<Array<Record<string, unknown>>>([]);
  const [shows, setShows] = useState<Array<{ id: string; title: string; show_type: string; short_name: string }>>([]);
  const [team, setTeam] = useState<Array<{ id: string; name: string; roles: string[] }>>([]);
  const [search, setSearch] = useState('');
  const [showFilter, setShowFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    show_id: '',
    episode_number: 2,
    title: '',
    assigned_editor_id: '',
    edit_deadline: '',
    editing_instructions: '',
  });
  const [error, setError] = useState('');

  const canCreate = hasRole(user, ['admin', 'producer', 'camera_crew']);

  async function load() {
    const qs = new URLSearchParams();
    if (showFilter) qs.set('showId', showFilter);
    if (statusFilter) qs.set('status', statusFilter);
    if (search) qs.set('search', search);
    const [epRes, shRes, tmRes] = await Promise.all([
      api<{ episodes: Array<Record<string, unknown>> }>(`/api/episodes?${qs.toString()}`),
      api<{ shows: Array<{ id: string; title: string; show_type: string; short_name: string }> }>('/api/shows'),
      api<{ users: Array<{ id: string; name: string; roles: string[] }> }>('/api/team'),
    ]);
    setEpisodes(epRes.episodes);
    const selectableShows = shRes.shows.filter((s) => s.show_type !== 'parent_brand');
    setShows(selectableShows);
    if (!form.show_id && selectableShows[0]) {
      setForm((f) => ({ ...f, show_id: selectableShows[0].id }));
    }
    setTeam(tmRes.users);
  }

  useEffect(() => {
    load();
  }, [showFilter, statusFilter]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await api<{ id: string }>('/api/episodes', {
        method: 'POST',
        body: {
          show_id: form.show_id,
          episode_number: Number(form.episode_number),
          title: form.title,
          assigned_editor_id: form.assigned_editor_id || null,
          edit_deadline: form.edit_deadline ? new Date(form.edit_deadline).toISOString() : null,
          editing_instructions: form.editing_instructions,
        },
      });
      playTone('success');
      setCreateOpen(false);
      onNavigate({ page: 'episodes', episodeId: res.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create episode');
    }
  }

  const editors = team.filter((u) => u.roles.includes('editor') || u.roles.includes('producer'));

  return (
    <div className="space-y-4 max-w-[1550px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-display uppercase tracking-widest text-sky-400 font-bold">
            Permanent Episode Workspaces
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Episodes</h1>
        </div>
        {canCreate && (
          <button
            onClick={() => setCreateOpen((o) => !o)}
            className="px-3.5 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-display font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Create Episode
          </button>
        )}
      </div>

      {createOpen && (
        <form onSubmit={handleCreate} className="hud-card p-4 border-t-2 border-t-sky-400 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <select
              required
              value={form.show_id}
              onChange={(e) => setForm({ ...form, show_id: e.target.value })}
              className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            >
              {shows.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              required
              value={form.episode_number}
              onChange={(e) => setForm({ ...form, episode_number: Number(e.target.value) })}
              placeholder="Episode #"
              className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            />
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Episode Title"
              className="md:col-span-2 px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            />
            <select
              value={form.assigned_editor_id}
              onChange={(e) => setForm({ ...form, assigned_editor_id: e.target.value })}
              className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            >
              <option value="">Assign Editor (Optional)...</option>
              {editors.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
            <input
              type="date"
              value={form.edit_deadline}
              onChange={(e) => setForm({ ...form, edit_deadline: e.target.value })}
              className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            />
            <input
              value={form.editing_instructions}
              onChange={(e) => setForm({ ...form, editing_instructions: e.target.value })}
              placeholder="Initial editing brief / instructions..."
              className="md:col-span-2 px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            />
          </div>
          {error && <div className="text-xs text-rose-400">{error}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-1.5 rounded bg-slate-800 text-xs cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 rounded bg-emerald-400 text-[#070A12] font-bold text-xs cursor-pointer">
              Create & Open Workspace
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="hud-card p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search by code, title, or show..."
            className="w-full pl-8 pr-3 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs"
          />
        </div>
        <select
          value={showFilter}
          onChange={(e) => setShowFilter(e.target.value)}
          className="px-3 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs"
        >
          <option value="">All Shows</option>
          {shows.map((s) => (
            <option key={s.id} value={s.id}>{s.title}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs"
        >
          <option value="">All Statuses</option>
          {[
            'footage_pending',
            'footage_received',
            'awaiting_assignment',
            'assigned',
            'editing',
            'awaiting_review',
            'revisions_required',
            'approved',
            'ready_to_publish',
            'scheduled',
            'published',
            'blocked',
          ].map((s) => (
            <option key={s} value={s}>{prettyStatus(s)}</option>
          ))}
        </select>
        <button onClick={load} className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer">
          Filter
        </button>
      </div>

      {/* Episodes Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {episodes.map((ep) => {
          const prog = ep.progress as { percent: number; requiredDeliverablesApproved: number; requiredDeliverablesTotal: number; clipsApproved: number; clipsTotal: number };
          return (
            <button
              key={ep.id as string}
              onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string })}
              className="hud-card hud-card-interactive p-4 text-left cursor-pointer flex flex-col justify-between gap-3"
              style={{ borderTopColor: ep.brand_color as string, borderTopWidth: '3px' }}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="font-mono-tc text-xs font-bold" style={{ color: ep.brand_color as string }}>
                    {ep.code as string}
                  </span>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(ep.status as string)}`}>
                    {prettyStatus(ep.status as string)}
                  </span>
                </div>
                <h3 className="font-display font-bold text-base text-white">{ep.title as string}</h3>
                <div className="text-xs text-slate-400 mt-0.5">{ep.show_title as string} · {ep.season_title as string}</div>
              </div>

              <div className="space-y-2">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Episode Progression</span>
                    <span className="font-mono-tc font-bold text-white">{prog.percent}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${prog.percent}%`, backgroundColor: ep.brand_color as string }}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
                  <span>Editor: <strong className="text-slate-200">{(ep.editor_name as string) || 'Unassigned'}</strong></span>
                  <span className="font-mono-tc">
                    Core {prog.requiredDeliverablesApproved}/{prog.requiredDeliverablesTotal} · Clips {prog.clipsApproved}/{prog.clipsTotal}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
        {episodes.length === 0 && (
          <div className="md:col-span-3 hud-card p-10 text-center text-sm text-slate-400">
            <Clapperboard className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No episodes match your filter. Create a new episode to start the post-production workflow.
          </div>
        )}
      </div>
    </div>
  );
}

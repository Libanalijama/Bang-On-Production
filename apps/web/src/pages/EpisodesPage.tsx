import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clapperboard, Plus, Search, X } from 'lucide-react';
import { Select } from '../components/Select';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface Props {
  user: AuthUser;
  initialShowId?: string;
  onNavigate: (next: RouteState) => void;
}

export function EpisodesPage({ user, initialShowId, onNavigate }: Props) {
  const [episodes, setEpisodes] = useState<Array<Record<string, unknown>>>([]);
  const [shows, setShows] = useState<Array<{ id: string; title: string; show_type: string; brand_color: string; logo_path?: string | null }>>([]);
  const [team, setTeam] = useState<Array<{ id: string; name: string; roles: string[] }>>([]);
  const [search, setSearch] = useState('');
  const [showFilter, setShowFilter] = useState(initialShowId || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    show_id: initialShowId || '',
    episode_number: 1,
    title: '',
    assigned_editor_id: '',
    edit_deadline: '',
    editing_instructions: '',
  });
  const [error, setError] = useState('');

  const canCreate = hasRole(user, ['admin', 'producer', 'camera_crew']);

  useEffect(() => {
    setShowFilter(initialShowId || '');
    if (initialShowId) {
      setForm((f) => ({ ...f, show_id: initialShowId }));
    }
  }, [initialShowId]);

  async function load() {
    const qs = new URLSearchParams();
    if (showFilter) qs.set('showId', showFilter);
    if (statusFilter) qs.set('status', statusFilter);
    if (search) qs.set('search', search);
    const [epRes, shRes, tmRes] = await Promise.all([
      api<{ episodes: Array<Record<string, unknown>> }>(`/api/episodes?${qs.toString()}`),
      api<{ shows: Array<{ id: string; title: string; show_type: string; brand_color: string; logo_path?: string | null }> }>('/api/shows'),
      api<{ users: Array<{ id: string; name: string; roles: string[] }> }>('/api/team'),
    ]);
    const activeEps = epRes.episodes.filter((e) => e.status !== 'archived');
    setEpisodes(activeEps);
    const selectableShows = shRes.shows.filter((s) => s.show_type !== 'parent_brand');
    setShows(selectableShows);
    if (!form.show_id && selectableShows[0]) {
      setForm((f) => ({ ...f, show_id: showFilter || selectableShows[0].id }));
    }
    setTeam(tmRes.users);
  }

  useEffect(() => {
    load();
  }, [showFilter, statusFilter]);

  const activeShow = shows.find((s) => s.id === showFilter) || null;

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
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {activeShow && (
            <button
              onClick={() => onNavigate({ page: 'shows' })}
              className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-slate-300 cursor-pointer"
              title="Back to Shows"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          {activeShow?.logo_path && (
            <div className="h-10 w-14 rounded-lg bg-[#0B111E] border border-white/10 p-1.5 flex items-center justify-center">
              <img src={activeShow.logo_path} alt={activeShow.title} className="max-h-full max-w-full object-contain" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-white">
                {activeShow ? activeShow.title : 'All Episodes'}
              </h1>
              {activeShow && (
                <button
                  onClick={() => {
                    setShowFilter('');
                    onNavigate({ page: 'episodes' });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-[11px] text-slate-300 cursor-pointer"
                >
                  Show All Shows
                </button>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {activeShow
                ? `Showing only episodes for ${activeShow.title}`
                : 'Select any episode to open its workspace'}
            </p>
          </div>
        </div>
        {canCreate && (
          <button
            onClick={() => {
              if (showFilter) setForm((f) => ({ ...f, show_id: showFilter }));
              setCreateOpen(true);
            }}
            className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Episode
          </button>
        )}
      </div>

      {/* Clean Filter Bar with Custom Dark Dropdowns */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search episodes..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 text-xs focus:outline-none focus:border-sky-400/60"
          />
        </div>
        <Select
          value={showFilter}
          onChange={setShowFilter}
          className="w-56"
          options={[
            { value: '', label: 'All Shows' },
            ...shows.map((s) => ({ value: s.id, label: s.title, dotColor: s.brand_color })),
          ]}
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          className="w-44"
          options={[
            { value: '', label: 'All Statuses' },
            ...[
              'footage_pending',
              'footage_received',
              'assigned',
              'editing',
              'awaiting_review',
              'revisions_required',
              'approved',
              'scheduled',
              'published',
            ].map((s) => ({ value: s, label: prettyStatus(s) })),
          ]}
        />
      </div>

      {/* Clean, Spacious Episode Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {episodes.map((ep) => {
          const prog = ep.progress as { percent: number };
          return (
            <button
              key={ep.id as string}
              onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string })}
              className="hud-card hud-card-interactive p-5 text-left cursor-pointer flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="inline-flex items-center gap-2 text-xs font-mono-tc font-semibold text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ep.brand_color as string }} />
                    {ep.code as string}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(ep.status as string)}`}>
                    {prettyStatus(ep.status as string)}
                  </span>
                </div>
                <h3 className="font-display font-semibold text-base text-white leading-snug">{ep.title as string}</h3>
                <div className="text-xs text-slate-400 mt-1">{ep.show_title as string}</div>
              </div>

              <div className="space-y-2.5">
                <div className="h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-500" style={{ width: `${prog.percent}%`, backgroundColor: ep.brand_color as string }} />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{(ep.editor_name as string) || 'Unassigned'}</span>
                  <span className="font-mono-tc text-slate-300">{prog.percent}%</span>
                </div>
              </div>
            </button>
          );
        })}
        {episodes.length === 0 && (
          <div className="md:col-span-3 hud-card p-12 text-center text-sm text-slate-400">
            <Clapperboard className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No episodes found. Click <strong>New Episode</strong> to start one.
          </div>
        )}
      </div>

      {/* Clean New Episode Modal */}
      {createOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-lg rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">New Episode</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-slate-400 mb-1">Show</label>
                  <Select
                    value={form.show_id}
                    onChange={(v) => setForm({ ...form, show_id: v })}
                    className="w-full"
                    options={shows.map((s) => ({ value: s.id, label: s.title, dotColor: s.brand_color }))}
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Episode #</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.episode_number}
                    onChange={(e) => setForm({ ...form, episode_number: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Episode Title</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Premier League Legends & Wild Misses"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Assign Editor</label>
                  <Select
                    value={form.assigned_editor_id}
                    onChange={(v) => setForm({ ...form, assigned_editor_id: v })}
                    className="w-full"
                    options={[{ value: '', label: 'Unassigned' }, ...editors.map((u) => ({ value: u.id, label: u.name }))]}
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Deadline</label>
                  <input
                    type="date"
                    value={form.edit_deadline}
                    onChange={(e) => setForm({ ...form, edit_deadline: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Editing Brief</label>
                <textarea
                  rows={3}
                  value={form.editing_instructions}
                  onChange={(e) => setForm({ ...form, editing_instructions: e.target.value })}
                  placeholder="Notes for the editor..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                />
              </div>
            </div>

            {error && <div className="text-xs text-rose-400">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] text-xs text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs cursor-pointer">
                Create Episode
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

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
    <div className="space-y-6 max-w-[1440px] mx-auto page-enter">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex items-center gap-3">
          {activeShow && (
            <button
              onClick={() => onNavigate({ page: 'shows' })}
              className="h-9 w-9 rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer"
              title="Back to shows"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
          {activeShow?.logo_path && (
            <div className="h-10 w-14 rounded-lg bg-[#19191B] border border-[rgba(237,237,237,0.08)] p-1.5 flex items-center justify-center">
              <img src={activeShow.logo_path} alt={activeShow.title} className="max-h-full max-w-full object-contain" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">
                {activeShow ? activeShow.title : 'Episodes'}
              </h1>
              {activeShow && (
                <button
                  onClick={() => {
                    setShowFilter('');
                    onNavigate({ page: 'episodes' });
                  }}
                  className="h-7 px-2.5 rounded-md btn-secondary text-[11px] cursor-pointer"
                >
                  Show all shows
                </button>
              )}
            </div>
            <p className="text-[13px] text-[#A1A1A6] mt-0.5">
              {activeShow
                ? `Showing episodes for ${activeShow.title}`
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
            className="h-9 px-4 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} /> New episode
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-[#85858B] absolute left-3 top-2.5" strokeWidth={1.5} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search episodes..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#19191B] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
          />
        </div>
        <Select
          value={showFilter}
          onChange={setShowFilter}
          className="w-56"
          options={[
            { value: '', label: 'All shows' },
            ...shows.map((s) => ({ value: s.id, label: s.title, dotColor: s.brand_color })),
          ]}
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          className="w-44"
          options={[
            { value: '', label: 'All statuses' },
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

      {/* Episode Cards */}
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
                  <span className="inline-flex items-center gap-2 text-[12px] font-mono-tc font-medium text-[#A1A1A6] min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ep.brand_color as string }} />
                    <span className="truncate">{ep.code as string}</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 whitespace-nowrap ${statusColor(ep.status as string)}`}>
                    {prettyStatus(ep.status as string)}
                  </span>
                </div>
                <h3 className="font-medium text-[15px] text-[#EDEDED] leading-snug">{ep.title as string}</h3>
                <div className="text-[12px] text-[#85858B] mt-1">{ep.show_title as string}</div>
              </div>

              <div className="space-y-2">
                <div className="h-1 rounded-full bg-[#232325] overflow-hidden">
                  <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${prog.percent}%`, backgroundColor: ep.brand_color as string }} />
                </div>
                <div className="flex items-center justify-between text-[12px] text-[#85858B]">
                  <span>{(ep.editor_name as string) || 'Unassigned'}</span>
                  <span className="font-mono-tc text-[#A1A1A6]">{prog.percent}%</span>
                </div>
              </div>
            </button>
          );
        })}
        {episodes.length === 0 && (
          <div className="md:col-span-3 hud-card p-12 text-center text-[13px] text-[#85858B]">
            <Clapperboard className="w-7 h-7 mx-auto mb-2 text-[#606066]" strokeWidth={1.5} />
            No episodes found. Click <span className="text-[#EDEDED] font-medium">New episode</span> to start one.
          </div>
        )}
      </div>

      {/* New Episode Modal */}
      {createOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-lg rounded-xl bg-[#19191B] border border-[rgba(237,237,237,0.12)] p-6 space-y-4 dropdown-pop">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-medium text-[#EDEDED]">New episode</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 rounded-lg text-[#85858B] hover:text-[#EDEDED] cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-3 text-[12px]">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-[#A1A1A6] mb-1.5">Show</label>
                  <Select
                    value={form.show_id}
                    onChange={(v) => setForm({ ...form, show_id: v })}
                    className="w-full"
                    options={shows.map((s) => ({ value: s.id, label: s.title, dotColor: s.brand_color }))}
                  />
                </div>
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Episode #</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.episode_number}
                    onChange={(e) => setForm({ ...form, episode_number: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] font-mono-tc"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Episode title</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Premier League Legends & Wild Misses"
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Assign editor</label>
                  <Select
                    value={form.assigned_editor_id}
                    onChange={(v) => setForm({ ...form, assigned_editor_id: v })}
                    className="w-full"
                    options={[{ value: '', label: 'Unassigned' }, ...editors.map((u) => ({ value: u.id, label: u.name }))]}
                  />
                </div>
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Deadline</label>
                  <input
                    type="date"
                    value={form.edit_deadline}
                    onChange={(e) => setForm({ ...form, edit_deadline: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Editing brief</label>
                <textarea
                  rows={3}
                  value={form.editing_instructions}
                  onChange={(e) => setForm({ ...form, editing_instructions: e.target.value })}
                  placeholder="Notes for the editor..."
                  className="w-full px-3 py-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066]"
                />
              </div>
            </div>

            {error && <div className="text-[12px] text-[#E5484D]">{error}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="h-9 px-4 rounded-lg btn-secondary text-[13px] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="h-9 px-4 rounded-lg btn-primary text-[13px] cursor-pointer">
                Create episode
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

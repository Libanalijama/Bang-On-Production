import React, { useEffect, useState } from 'react';
import { AlertOctagon, Bot, CheckCircle2, Film, Play, Plus, Trash2 } from 'lucide-react';
import { Select } from '../components/Select';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

export function MyTasksPage({ user, onNavigate }: { user: AuthUser; onNavigate: (next: RouteState) => void }) {
  const [tasks, setTasks] = useState<Array<Record<string, unknown>>>([]);
  const [episodes, setEpisodes] = useState<Array<{ id: string; code: string; title: string }>>([]);
  const [team, setTeam] = useState<Array<{ id: string; name: string }>>([]);
  const [mineOnly, setMineOnly] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    episode_id: '',
    title: '',
    task_type: 'edit_long_form',
    priority: 'medium',
    assigned_to_id: user.id,
    is_ai_agent_task: false,
    due_at: '',
  });

  async function load() {
    const [tRes, eRes, uRes] = await Promise.all([
      api<{ tasks: Array<Record<string, unknown>> }>(`/api/tasks?mine=${mineOnly ? 'true' : 'false'}`),
      api<{ episodes: Array<{ id: string; code: string; title: string }> }>('/api/episodes'),
      api<{ users: Array<{ id: string; name: string }> }>('/api/team'),
    ]);
    setTasks(tRes.tasks);
    setEpisodes(eRes.episodes);
    setTeam(uRes.users);
    if (!form.episode_id && eRes.episodes[0]) setForm((f) => ({ ...f, episode_id: eRes.episodes[0].id }));
  }

  useEffect(() => {
    load();
  }, [mineOnly]);

  async function updateTask(id: string, patch: Record<string, unknown>) {
    await api(`/api/tasks/${id}`, { method: 'PATCH', body: patch });
    playTone(patch.status === 'done' ? 'success' : 'tick');
    load();
  }

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    await api('/api/tasks', {
      method: 'POST',
      body: {
        ...form,
        due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
      },
    });
    playTone('success');
    setCreateOpen(false);
    setForm({ ...form, title: '' });
    load();
  }

  return (
    <div className="space-y-5 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">My Tasks</h1>
          <p className="text-xs text-slate-400 mt-0.5">Track your active production tasks, blockers, and deadlines</p>
        </div>
        <div className="flex items-center gap-2">
          {hasRole(user, ['admin', 'producer']) && (
            <button
              onClick={() => setMineOnly((m) => !m)}
              className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/[0.08] text-xs text-slate-200 cursor-pointer"
            >
              {mineOnly ? 'Showing: My Tasks' : 'Showing: All Studio Tasks'}
            </button>
          )}
          <button
            onClick={() => setCreateOpen((o) => !o)}
            className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Task
          </button>
        </div>
      </div>

      {createOpen && (
        <form onSubmit={createTask} className="hud-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs border-t-2 border-t-sky-400">
          <Select
            value={form.episode_id}
            onChange={(val) => setForm({ ...form, episode_id: val })}
            placeholder="Choose episode..."
            options={episodes.map((ep) => ({ value: ep.id, label: `${ep.code} — ${ep.title}` }))}
          />
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Task title" className="md:col-span-2 px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 focus:outline-none focus:border-sky-400/60" />
          <Select
            value={form.task_type}
            onChange={(val) => setForm({ ...form, task_type: val })}
            options={[
              { value: 'edit_long_form', label: 'Edit Long-Form' },
              { value: 'edit_clip', label: 'Edit Short-Form Clip' },
              { value: 'revisions', label: 'Address Revisions' },
              { value: 'thumbnail', label: 'Thumbnail Design' },
              { value: 'packaging', label: 'Packaging' },
              { value: 'ai_agent', label: 'AI Agent Assisted Task' },
            ]}
          />
          <Select
            value={form.assigned_to_id}
            onChange={(val) => setForm({ ...form, assigned_to_id: val })}
            placeholder="Assign to..."
            options={team.map((u) => ({ value: u.id, label: u.name }))}
          />
          <Select
            value={form.priority}
            onChange={(val) => setForm({ ...form, priority: val })}
            options={[
              { value: 'low', label: 'Low Priority' },
              { value: 'medium', label: 'Medium Priority' },
              { value: 'high', label: 'High Priority' },
              { value: 'urgent', label: 'Urgent Priority' },
            ]}
          />
          <input type="date" value={form.due_at} onChange={(e) => setForm({ ...form, due_at: e.target.value })} className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 focus:outline-none focus:border-sky-400/60" />
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-300 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold cursor-pointer">Create Task</button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        {tasks.map((t) => (
          <div
            key={t.id as string}
            className="hud-card p-3.5 flex flex-wrap items-center justify-between gap-3"
            style={{ borderLeftColor: t.brand_color as string, borderLeftWidth: '3px' }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono-tc text-xs font-bold text-sky-400">{t.episode_code as string}</span>
                <span className="text-sm font-semibold text-white">{t.title as string}</span>
                {Boolean(t.is_ai_agent_task) && (
                  <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px] font-display uppercase flex items-center gap-1">
                    <Bot className="w-3 h-3" /> AI Assisted
                  </span>
                )}
                <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(t.status as string)}`}>
                  {prettyStatus(t.status as string)}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {String(t.assignee_name || 'Unassigned')} · <span className="capitalize">{String(t.priority)} priority</span>
                {Boolean(t.due_at) && ` · Due ${new Date(String(t.due_at)).toLocaleDateString()}`}
              </div>
              {Boolean(t.blocker_reason) && (
                <div className="text-xs text-rose-300 mt-1">Blocker: {String(t.blocker_reason)}</div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onNavigate({ page: 'episodes', episodeId: t.episode_id as string })}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 text-xs cursor-pointer"
              >
                Open Episode
              </button>
              {t.status === 'todo' && (
                <button
                  onClick={() => updateTask(t.id as string, { status: 'in_progress' })}
                  className="px-2.5 py-1.5 rounded bg-sky-500/20 text-sky-300 text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3 h-3" /> Start
                </button>
              )}
              {t.status !== 'done' && (
                <>
                  <button
                    onClick={() => {
                      const reason = window.prompt('Describe blocker or missing footage:');
                      if (reason) updateTask(t.id as string, { status: 'blocked', blocker_reason: reason });
                    }}
                    className="px-2.5 py-1.5 rounded bg-rose-500/15 text-rose-300 text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <AlertOctagon className="w-3 h-3" /> Blocker
                  </button>
                  <button
                    onClick={() => updateTask(t.id as string, { status: 'done' })}
                    className="px-2.5 py-1.5 rounded bg-emerald-500/20 text-emerald-300 text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3 h-3" /> Done
                  </button>
                </>
              )}
              {hasRole(user, ['admin', 'producer']) && (
                <button
                  onClick={async () => {
                    await api(`/api/tasks/${t.id}`, { method: 'DELETE' });
                    playTone('tick');
                    load();
                  }}
                  className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  title="Delete task"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
        {tasks.length === 0 && (
          <div className="hud-card p-8 text-center text-xs text-slate-400">
            No tasks assigned in this view. Create a task or assign an editor on an episode.
          </div>
        )}
      </div>
    </div>
  );
}

export function EditingPage({ onNavigate }: { onNavigate: (next: RouteState) => void }) {
  const [episodes, setEpisodes] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    api<{ episodes: Array<Record<string, unknown>> }>('/api/episodes').then((r) => setEpisodes(r.episodes));
  }, []);

  const activeEditing = episodes.filter((e) =>
    ['footage_received', 'awaiting_assignment', 'assigned', 'editing', 'awaiting_review', 'revisions_required'].includes(
      e.status as string
    )
  );

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Editing</h1>
        <p className="text-xs text-slate-400 mt-0.5">Episodes in active editing and ready for review cuts</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {activeEditing.map((ep) => (
          <div key={ep.id as string} className="hud-card p-5 space-y-3.5" style={{ borderTopColor: ep.brand_color as string, borderTopWidth: '3px' }}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono-tc text-xs font-bold" style={{ color: ep.brand_color as string }}>{ep.code as string}</div>
                <div className="font-display font-bold text-base text-white mt-0.5">{ep.title as string}</div>
                <div className="text-xs text-slate-400 mt-0.5">Editor: {(ep.editor_name as string) || 'Unassigned'}</div>
              </div>
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(ep.status as string)}`}>
                {prettyStatus(ep.status as string)}
              </span>
            </div>
            <p className="text-xs text-slate-300 bg-[#0B111E] p-3 rounded-xl border border-white/[0.06] line-clamp-3">
              {(ep.editing_instructions as string) || 'No editing notes added yet.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string, episodeTab: 'versions' })}
                className="px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs cursor-pointer"
              >
                Upload Cut
              </button>
              <button
                onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string, episodeTab: 'footage' })}
                className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
              >
                Raw Footage
              </button>
              <button
                onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string, episodeTab: 'overview' })}
                className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5 text-sky-400" /> Episode Brief
              </button>
            </div>
          </div>
        ))}
        {activeEditing.length === 0 && (
          <div className="md:col-span-2 hud-card p-12 text-center text-xs text-slate-400">
            <Film className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No episodes are currently in active editing. Complete footage handover on an episode to move it here.
          </div>
        )}
      </div>
    </div>
  );
}

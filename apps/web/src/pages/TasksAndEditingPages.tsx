import React, { useEffect, useState } from 'react';
import { AlertOctagon, ArrowRight, CheckCircle2, FileText, Film, Play, Plus, Trash2 } from 'lucide-react';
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
    <div className="space-y-6 max-w-[1400px] mx-auto page-enter">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">My tasks</h1>
          <p className="text-[13px] text-[#A1A1A6] mt-1">Track your active production tasks, blockers, and deadlines</p>
        </div>
        <div className="flex items-center gap-2">
          {hasRole(user, ['admin', 'producer']) && (
            <button
              onClick={() => setMineOnly((m) => !m)}
              className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] cursor-pointer"
            >
              {mineOnly ? 'Showing: My tasks' : 'Showing: All studio tasks'}
            </button>
          )}
          <button
            onClick={() => setCreateOpen((o) => !o)}
            className="h-9 px-4 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} /> New task
          </button>
        </div>
      </div>

      {createOpen && (
        <form onSubmit={createTask} className="hud-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-[12px]">
          <Select
            value={form.episode_id}
            onChange={(val) => setForm({ ...form, episode_id: val })}
            placeholder="Choose episode..."
            options={episodes.map((ep) => ({ value: ep.id, label: `${ep.code} — ${ep.title}` }))}
          />
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Task title" className="md:col-span-2 h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]" />
          <Select
            value={form.task_type}
            onChange={(val) => setForm({ ...form, task_type: val })}
            options={[
              { value: 'edit_long_form', label: 'Edit long-form' },
              { value: 'edit_clip', label: 'Edit short-form clip' },
              { value: 'revisions', label: 'Address revisions' },
              { value: 'thumbnail', label: 'Thumbnail design' },
              { value: 'packaging', label: 'Packaging' },
              { value: 'ai_agent', label: 'AI assisted task' },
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
              { value: 'low', label: 'Low priority' },
              { value: 'medium', label: 'Medium priority' },
              { value: 'high', label: 'High priority' },
              { value: 'urgent', label: 'Urgent priority' },
            ]}
          />
          <input type="date" value={form.due_at} onChange={(e) => setForm({ ...form, due_at: e.target.value })} className="h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] focus:outline-none focus:border-[rgba(237,237,237,0.28)]" />
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] cursor-pointer">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg btn-primary text-[13px] cursor-pointer">Create task</button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        {tasks.map((t) => {
          const rawCount = Number(t.raw_footage_count || 0);
          const versionCount = Number(t.version_count || 0);
          const openComments = Number(t.open_comments_count || 0);
          const epProgress = Number(t.episode_progress_pct || 0);
          return (
            <div
              key={t.id as string}
              className="hud-card p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 font-mono-tc text-[12px] font-medium text-[#A1A1A6]">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.brand_color as string }} />
                    {t.episode_code as string}
                  </span>
                  <span className="text-[14px] font-medium text-[#EDEDED]">{t.title as string}</span>
                  {Boolean(t.is_ai_agent_task) && (
                    <span className="px-2 py-0.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[#A1A1A6] text-[11px] inline-flex items-center gap-1">
                      <FileText className="w-3 h-3" strokeWidth={1.5} /> Automated
                    </span>
                  )}
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(t.status as string)}`}>
                    {prettyStatus(t.status as string)}
                  </span>
                </div>

                {Boolean(t.description) && (
                  <div className="text-[12px] text-[#A1A1A6]">{String(t.description)}</div>
                )}

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#85858B]">
                  <span>{String(t.assignee_name || 'Unassigned')}</span>
                  <span>·</span>
                  <span>
                    Pipeline:{' '}
                    <span className="text-[#EDEDED] font-medium">{prettyStatus(String(t.episode_status || 'assigned'))}</span>
                  </span>
                  <span>·</span>
                  <span className="font-mono-tc">
                    {rawCount} raw {rawCount === 1 ? 'file' : 'files'}
                    {t.handover_status === 'verified' ? ' (verified)' : ''}
                  </span>
                  <span>·</span>
                  <span className="font-mono-tc">
                    {versionCount} {versionCount === 1 ? 'cut' : 'cuts'}
                  </span>
                  {openComments > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-[#E5A93B] font-medium">
                        {openComments} open {openComments === 1 ? 'note' : 'notes'}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="font-mono-tc">{epProgress}% complete</span>
                  {Boolean(t.due_at) && (
                    <>
                      <span>·</span>
                      <span>Due {new Date(String(t.due_at)).toLocaleDateString()}</span>
                    </>
                  )}
                </div>

                {Boolean(t.blocker_reason) && (
                  <div className="text-[12px] text-[#E5484D]">Blocker: {String(t.blocker_reason)}</div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <button
                  onClick={() => onNavigate({ page: 'episodes', episodeId: t.episode_id as string })}
                  className="h-8 px-3 rounded-lg btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  Open pipeline <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                {t.status === 'todo' && (
                  <button
                    onClick={() => updateTask(t.id as string, { status: 'in_progress' })}
                    className="h-8 px-2.5 rounded-lg btn-secondary text-[12px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3" strokeWidth={1.5} /> Start
                  </button>
                )}
                {t.status !== 'done' && (
                  <>
                    <button
                      onClick={() => {
                        const reason = window.prompt('Describe blocker or missing footage:');
                        if (reason) updateTask(t.id as string, { status: 'blocked', blocker_reason: reason });
                      }}
                      className="h-8 px-2.5 rounded-lg btn-secondary text-[#E5484D] hover:bg-[#E5484D]/12 text-[12px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <AlertOctagon className="w-3 h-3" strokeWidth={1.5} /> Blocker
                    </button>
                    <button
                      onClick={() => updateTask(t.id as string, { status: 'done' })}
                      className="h-8 px-2.5 rounded-lg btn-secondary text-[#4CC38A] text-[12px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" strokeWidth={1.5} /> Done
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
                    className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center text-[#85858B] hover:text-[#E5484D] cursor-pointer"
                    title="Delete task"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {tasks.length === 0 && (
          <div className="hud-card p-10 text-center text-[13px] text-[#85858B]">
            No tasks assigned yet. When an episode or raw footage is assigned to you, it appears here automatically.
          </div>
        )}
      </div>
    </div>
  );
}

export function EditingPage({ user, onNavigate }: { user: AuthUser; onNavigate: (next: RouteState) => void }) {
  const [episodes, setEpisodes] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    api<{ episodes: Array<Record<string, unknown>> }>('/api/episodes').then((r) => setEpisodes(r.episodes));
  }, []);

  const isProducer = hasRole(user, ['admin', 'producer']);
  const activeEditing = episodes.filter((e) => {
    const st = String(e.status || '');
    if (st === 'archived' || st === 'published') return false;
    // Assigned editors always see all of their active assigned episodes so nothing ever vanishes!
    if (!isProducer) return true;
    return ['footage_received', 'awaiting_assignment', 'assigned', 'editing', 'awaiting_review', 'revisions_required'].includes(st);
  });

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto page-enter">
      <div>
        <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">Editing</h1>
        <p className="text-[13px] text-[#A1A1A6] mt-1">Open any episode pipeline to view footage, editing notes, cuts, and clips</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {activeEditing.map((ep) => {
          const prog = (ep.progress as { percent?: number }) || {};
          const pct = Number(prog.percent || 0);
          return (
            <div key={ep.id as string} className="hud-card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 font-mono-tc text-[12px] font-medium text-[#A1A1A6]">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ep.brand_color as string }} />
                      {ep.code as string}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string })}
                      className="block text-left font-medium text-[16px] text-[#EDEDED] hover:text-white mt-1 cursor-pointer transition-colors"
                    >
                      {ep.title as string}
                    </button>
                    <div className="text-[12px] text-[#85858B] mt-0.5">
                      Editor: {(ep.editor_name as string) || 'Unassigned'}
                      {Boolean(ep.edit_deadline) ? ` · Due ${new Date(String(ep.edit_deadline)).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 whitespace-nowrap ${statusColor(ep.status as string)}`}>
                    {prettyStatus(ep.status as string)}
                  </span>
                </div>

                <p className="text-[12px] text-[#A1A1A6] bg-[#141415] p-3 rounded-lg border border-[rgba(237,237,237,0.06)] line-clamp-3">
                  {(ep.editing_instructions as string) || 'No editing notes added yet'}
                </p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#85858B]">
                    <span>Pipeline progress</span>
                    <span className="font-mono-tc text-[#A1A1A6]">{pct}%</span>
                  </div>
                  <div className="h-1 rounded-full bg-[#232325] overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: ep.brand_color as string }} />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id as string })}
                  className="h-9 px-4 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  Open pipeline <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          );
        })}
        {activeEditing.length === 0 && (
          <div className="md:col-span-2 hud-card p-12 text-center text-[13px] text-[#85858B]">
            <Film className="w-7 h-7 mx-auto mb-2 text-[#606066]" strokeWidth={1.5} />
            No episodes are currently assigned for editing.
          </div>
        )}
      </div>
    </div>
  );
}

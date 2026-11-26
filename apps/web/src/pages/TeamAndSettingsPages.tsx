import React, { useEffect, useState } from 'react';
import { HardDrive, Pencil, Plus, Shield, Sparkles, Trash2, Volume2, X } from 'lucide-react';
import { api, prettyStatus } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RoleCode } from '../lib/types';

const ALL_ROLES: Array<{ code: RoleCode; label: string; desc: string }> = [
  { code: 'admin', label: 'Admin', desc: 'Full system settings & team access' },
  { code: 'producer', label: 'Producer', desc: 'Manage episodes, assign editors, approve cuts' },
  { code: 'camera_crew', label: 'Camera Crew', desc: 'Hand over & verify recorded footage' },
  { code: 'editor', label: 'Editor', desc: 'Edit assigned episodes & clips' },
  { code: 'reviewer', label: 'Reviewer', desc: 'Watch videos & leave timestamp feedback' },
  { code: 'publisher', label: 'Publisher', desc: 'Schedule & publish approved content' },
  { code: 'external_collaborator', label: 'External', desc: 'Restricted guest access' },
];

export function TeamPage({ user }: { user: AuthUser }) {
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<{ id: string; name: string; roles: RoleCode[] } | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', title: '', roles: ['editor'] as RoleCode[] });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const isAdmin = user.roles.includes('admin');

  async function load() {
    const res = await api<{ users: Array<Record<string, unknown>> }>('/api/team');
    setUsers(res.users.filter((u) => Boolean(u.is_active)));
  }

  useEffect(() => {
    load();
  }, []);

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await api('/api/team/users', { method: 'POST', body: form });
      playTone('success');
      setAddOpen(false);
      setForm({ name: '', email: '', password: '', title: '', roles: ['editor'] });
      setMsg('Team member added.');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to add member');
    }
  }

  async function saveMemberRoles() {
    if (!editingMember || editingMember.roles.length === 0) return;
    await api(`/api/team/users/${editingMember.id}/roles`, { method: 'PATCH', body: { roles: editingMember.roles } });
    playTone('success');
    setEditingMember(null);
    setMsg('Permissions updated.');
    load();
  }

  async function removeMember(id: string, name: string) {
    if (!window.confirm(`Remove ${name} from active team access?`)) return;
    setErr('');
    try {
      await api(`/api/team/users/${id}`, { method: 'DELETE' });
      playTone('tick');
      setMsg(`${name} removed.`);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not remove user');
    }
  }

  return (
    <div className="space-y-5 max-w-[1300px] mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Team</h1>
          <p className="text-xs text-slate-400 mt-0.5">{users.length} active members</p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setAddOpen(true)}
            className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Member
          </button>
        )}
      </div>

      {msg && <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">{err}</div>}

      {/* Clean, Spacious Roster Grid (shows ONLY active roles!) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {users.map((u) => {
          const roles = (u.roles as RoleCode[]) || [];
          const wl = u.workload as { activeEpisodes: number; openTasks: number };
          return (
            <div key={u.id as string} className="hud-card p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center font-display font-bold text-sm text-[#070A12] shrink-0"
                    style={{ backgroundColor: u.avatar_color as string }}
                  >
                    {String(u.name).slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="font-medium text-sm text-white truncate">{u.name as string}</div>
                    <div className="text-xs text-slate-400 truncate">{(u.title as string) || (u.email as string)}</div>
                  </div>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setEditingMember({ id: u.id as string, name: u.name as string, roles: [...roles] })}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
                      title="Edit roles"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {u.id !== user.id && (
                      <button
                        onClick={() => removeMember(u.id as string, u.name as string)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title="Remove member"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {roles.map((r) => (
                  <span key={r} className="px-2.5 py-1 rounded-lg bg-sky-500/12 text-sky-200 text-[11px] font-medium">
                    {prettyStatus(r)}
                  </span>
                ))}
              </div>

              <div className="pt-3 border-t border-white/[0.06] flex justify-between text-xs text-slate-400">
                <span>{wl.activeEpisodes} active episodes</span>
                <span>{wl.openTasks} open tasks</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Member Modal */}
      {addOpen && isAdmin && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={addUser} className="w-full max-w-md rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Add Team Member</h2>
              <button type="button" onClick={() => setAddOpen(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <input required placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input required type="email" placeholder="Email address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input required type="password" minLength={8} placeholder="Password (8+ characters)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              <input placeholder="Job title (optional)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />

              <div>
                <div className="text-slate-400 mb-2">Assign Roles</div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_ROLES.map((r) => {
                    const active = form.roles.includes(r.code);
                    return (
                      <button
                        type="button"
                        key={r.code}
                        onClick={() =>
                          setForm({
                            ...form,
                            roles: active ? form.roles.filter((x) => x !== r.code) : [...form.roles, r.code],
                          })
                        }
                        className={`px-2.5 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                          active ? 'bg-sky-400 text-[#070A12] font-semibold' : 'bg-white/[0.05] text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] text-xs cursor-pointer">Cancel</button>
              <button type="submit" disabled={form.roles.length === 0} className="px-4 py-2 rounded-lg bg-emerald-400 text-[#070A12] font-semibold text-xs cursor-pointer disabled:opacity-50">
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Roles Modal */}
      {editingMember && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white">Roles — {editingMember.name}</h2>
              <button onClick={() => setEditingMember(null)} className="p-1 text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-2">
              {ALL_ROLES.map((r) => {
                const active = editingMember.roles.includes(r.code);
                return (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => {
                      const next = active ? editingMember.roles.filter((x) => x !== r.code) : [...editingMember.roles, r.code];
                      if (next.length > 0) setEditingMember({ ...editingMember, roles: next });
                    }}
                    className={`w-full p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      active ? 'bg-sky-500/15 border-sky-400/50 text-white' : 'bg-[#0B111E] border-white/[0.06] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold">{r.label}</div>
                    <div className="text-[11px] opacity-80">{r.desc}</div>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditingMember(null)} className="px-3.5 py-2 rounded-lg bg-white/[0.06] text-xs cursor-pointer">Cancel</button>
              <button onClick={saveMemberRoles} className="px-4 py-2 rounded-lg bg-sky-400 text-[#070A12] font-semibold text-xs cursor-pointer">Save Roles</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SettingsPage({
  user,
  animationsEnabled,
  soundEnabled,
  onToggleAnimations,
  onToggleSound,
}: {
  user: AuthUser;
  animationsEnabled: boolean;
  soundEnabled: boolean;
  onToggleAnimations: () => void;
  onToggleSound: () => void;
}) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [foldersText, setFoldersText] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api<Record<string, unknown>>('/api/settings').then((res) => {
      setData(res);
      const org = res.organisation as { nasFolderTemplate?: string[] } | null;
      if (org?.nasFolderTemplate) setFoldersText(org.nasFolderTemplate.join('\n'));
    });
  }, []);

  const isAdmin = user.roles.includes('admin');
  const runtime = (data?.runtime as Record<string, string>) || {};
  const storageLocations = (data?.storageLocations as Array<Record<string, unknown>>) || [];
  const aiUsage = (data?.aiUsage as { total_calls: number; total_cost_usd: number }) || { total_calls: 0, total_cost_usd: 0 };
  const recentAudit = (data?.recentAudit as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-5 max-w-[1250px] mx-auto">
      <h1 className="font-display text-2xl font-bold text-white">Settings</h1>
      {msg && <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="hud-card p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" /> Preferences
          </h2>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.06] text-xs">
            <div>
              <div className="font-medium text-white">Animations</div>
              <div className="text-slate-400 mt-0.5">Smooth transitions & progress indicators</div>
            </div>
            <button onClick={onToggleAnimations} className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${animationsEnabled ? 'bg-sky-400 text-[#070A12]' : 'bg-white/[0.07] text-slate-400'}`}>
              {animationsEnabled ? 'On' : 'Reduced'}
            </button>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.06] text-xs">
            <div>
              <div className="font-medium text-white flex items-center gap-1.5"><Volume2 className="w-3.5 h-3.5" /> Sound Effects</div>
              <div className="text-slate-400 mt-0.5">Subtle chimes for approvals (muted during video playback)</div>
            </div>
            <button onClick={onToggleSound} className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${soundEnabled ? 'bg-emerald-400 text-[#070A12]' : 'bg-white/[0.07] text-slate-400'}`}>
              {soundEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <div className="hud-card p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-emerald-400" /> Storage & Local AI
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-[#0B111E] border border-white/[0.06]">
              <div className="text-slate-400">AI Engine</div>
              <div className="text-white font-medium mt-0.5">
                {runtime.aiProvider === 'offline_heuristic' || !runtime.aiProvider
                  ? 'Local Whisper Metal + Face Track'
                  : prettyStatus(runtime.aiProvider)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#0B111E] border border-white/[0.06]">
              <div className="text-slate-400">Tracked AI Cost</div>
              <div className="text-emerald-300 font-mono-tc font-medium mt-0.5">${Number(aiUsage.total_cost_usd || 0).toFixed(4)}</div>
            </div>
          </div>
          {storageLocations.map((s) => (
            <div key={s.id as string} className="p-3 rounded-xl bg-[#0B111E] border border-white/[0.06]">
              <div className="text-white font-medium">{s.name as string}</div>
              <div className="text-[11px] font-mono-tc text-slate-400 mt-0.5 truncate">{s.root_path as string}</div>
            </div>
          ))}
          {isAdmin && (
            <details className="pt-1">
              <summary className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer">
                Advanced: Storage Folder Template
              </summary>
              <div className="mt-2.5 space-y-2">
                <textarea
                  rows={6}
                  value={foldersText}
                  onChange={(e) => setFoldersText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-white/10 font-mono-tc text-[11px]"
                />
                <button
                  onClick={async () => {
                    const list = foldersText.split('\n').map((s) => s.trim()).filter(Boolean);
                    await api('/api/settings', { method: 'PATCH', body: { nasFolderTemplate: list } });
                    playTone('success');
                    setMsg('Storage folder template saved.');
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-sky-400 text-[#070A12] font-semibold cursor-pointer"
                >
                  Save Folder Template
                </button>
              </div>
            </details>
          )}
        </div>

        <div className="lg:col-span-2 hud-card p-5 space-y-3 text-xs">
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-400" /> Activity Audit Log
          </h2>
          {hasRole(user, ['admin', 'producer']) ? (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {recentAudit.map((a) => (
                <div key={a.id as string} className="pb-2 border-b border-white/[0.05]">
                  <div className="text-slate-200">{a.summary as string}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{(a.actor_name as string) || 'System'} · {new Date(a.created_at as string).toLocaleString()}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-slate-500">Audit logs are visible to Admins and Producers.</div>
          )}
        </div>
      </div>
    </div>
  );
}

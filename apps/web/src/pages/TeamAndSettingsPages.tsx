import React, { useEffect, useState } from 'react';
import { HardDrive, Plus, Shield, Sparkles, Users, Volume2 } from 'lucide-react';
import { api, prettyStatus } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RoleCode } from '../lib/types';

const ALL_ROLES: RoleCode[] = ['admin', 'producer', 'camera_crew', 'editor', 'reviewer', 'publisher', 'external_collaborator'];

export function TeamPage({ user }: { user: AuthUser }) {
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    title: '',
    roles: ['editor'] as RoleCode[],
  });
  const [msg, setMsg] = useState('');

  const isAdmin = user.roles.includes('admin');

  async function load() {
    const res = await api<{ users: Array<Record<string, unknown>> }>('/api/team');
    setUsers(res.users);
  }

  useEffect(() => {
    load();
  }, []);

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    await api('/api/team/users', { method: 'POST', body: form });
    playTone('success');
    setAddOpen(false);
    setForm({ name: '', email: '', password: '', title: '', roles: ['editor'] });
    setMsg('Team member added.');
    load();
  }

  async function toggleUserRole(targetId: string, currentRoles: RoleCode[], role: RoleCode) {
    const next = currentRoles.includes(role) ? currentRoles.filter((r) => r !== role) : [...currentRoles, role];
    if (next.length === 0) return;
    await api(`/api/team/users/${targetId}/roles`, { method: 'PATCH', body: { roles: next } });
    playTone('tick');
    load();
  }

  return (
    <div className="space-y-4 max-w-[1450px] mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-display uppercase tracking-widest text-sky-400 font-bold">Multi-Role Access Control</div>
          <h1 className="font-display text-2xl font-bold text-white">Team Roster & Permissions</h1>
        </div>
        {isAdmin && (
          <button
            onClick={() => setAddOpen((o) => !o)}
            className="px-3.5 py-2 rounded-lg bg-sky-400 text-[#070A12] font-display font-bold text-xs uppercase flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Member
          </button>
        )}
      </div>

      {msg && <div className="p-3 rounded bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300">{msg}</div>}

      {addOpen && isAdmin && (
        <form onSubmit={addUser} className="hud-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs border-t-2 border-t-sky-400">
          <input required placeholder="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
          <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
          <input required type="password" minLength={8} placeholder="Password (min 8 chars)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
          <input placeholder="Title / Role Description" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
          <div className="md:col-span-3 flex flex-wrap gap-2 items-center">
            {ALL_ROLES.map((r) => (
              <label key={r} className="flex items-center gap-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={form.roles.includes(r)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      roles: e.target.checked ? [...form.roles, r] : form.roles.filter((x) => x !== r),
                    })
                  }
                />
                {prettyStatus(r)}
              </label>
            ))}
          </div>
          <button type="submit" className="px-4 py-2 rounded bg-emerald-400 text-[#070A12] font-bold cursor-pointer">Create Account</button>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {users.map((u) => {
          const roles = (u.roles as RoleCode[]) || [];
          const wl = u.workload as { activeEpisodes: number; openTasks: number };
          return (
            <div key={u.id as string} className="hud-card p-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center font-display font-bold text-sm text-[#070A12]" style={{ backgroundColor: u.avatar_color as string }}>
                  {String(u.name).slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-white truncate">{u.name as string}</div>
                  <div className="text-[11px] text-slate-400 truncate">{(u.title as string) || (u.email as string)}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map((r) => {
                  const has = roles.includes(r);
                  if (!isAdmin && !has) return null;
                  return (
                    <button
                      key={r}
                      disabled={!isAdmin}
                      onClick={() => toggleUserRole(u.id as string, roles, r)}
                      className={`px-2 py-0.5 rounded text-[10px] font-display uppercase border ${
                        has
                          ? 'bg-sky-500/20 border-sky-500/40 text-sky-200'
                          : 'bg-slate-900 border-slate-800 text-slate-600 hover:text-slate-300'
                      } ${isAdmin ? 'cursor-pointer' : ''}`}
                    >
                      {r.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-800 flex justify-between text-[11px] font-mono-tc text-slate-400">
                <span>Active Episodes: <strong className="text-white">{wl.activeEpisodes}</strong></span>
                <span>Open Tasks: <strong className="text-white">{wl.openTasks}</strong></span>
              </div>
            </div>
          );
        })}
      </div>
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

  async function load() {
    const res = await api<Record<string, unknown>>('/api/settings');
    setData(res);
    const org = res.organisation as { nasFolderTemplate?: string[] } | null;
    if (org?.nasFolderTemplate) setFoldersText(org.nasFolderTemplate.join('\n'));
  }

  useEffect(() => {
    load();
  }, []);

  const isAdmin = user.roles.includes('admin');
  const runtime = (data?.runtime as Record<string, string>) || {};
  const storageLocations = (data?.storageLocations as Array<Record<string, unknown>>) || [];
  const aiUsage = (data?.aiUsage as { total_calls: number; total_cost_usd: number }) || { total_calls: 0, total_cost_usd: 0 };
  const recentAudit = (data?.recentAudit as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-4 max-w-[1400px] mx-auto">
      <div>
        <div className="text-[10px] font-display uppercase tracking-widest text-sky-400 font-bold">Studio Configuration</div>
        <h1 className="font-display text-2xl font-bold text-white">Settings, NAS & Integrations</h1>
      </div>

      {msg && <div className="p-3 rounded bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Gamified UI Preferences */}
        <div className="hud-card p-4 space-y-3">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" /> Interface Experience & Sound FX
          </h2>
          <div className="flex items-center justify-between p-3 rounded bg-[#070A12] border border-slate-800 text-xs">
            <div>
              <div className="font-semibold text-white">Smooth Tactical Animations</div>
              <div className="text-slate-400">Animated progress bars and subtle status transitions (automatically minimized in Reviews).</div>
            </div>
            <button onClick={onToggleAnimations} className={`px-3 py-1.5 rounded font-bold cursor-pointer ${animationsEnabled ? 'bg-sky-400 text-[#070A12]' : 'bg-slate-800 text-slate-400'}`}>
              {animationsEnabled ? 'ON' : 'REDUCED'}
            </button>
          </div>
          <div className="flex items-center justify-between p-3 rounded bg-[#070A12] border border-slate-800 text-xs">
            <div>
              <div className="font-semibold text-white flex items-center gap-1.5"><Volume2 className="w-3.5 h-3.5" /> Optional UI Sound Effects</div>
              <div className="text-slate-400">Subtle synthesized chimes for approvals and milestones. Always silenced while playing video.</div>
            </div>
            <button onClick={onToggleSound} className={`px-3 py-1.5 rounded font-bold cursor-pointer ${soundEnabled ? 'bg-emerald-400 text-[#070A12]' : 'bg-slate-800 text-slate-400'}`}>
              {soundEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Runtime & AI Provider Cost Tracking */}
        <div className="hud-card p-4 space-y-3 text-xs">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-emerald-400" /> Storage, AI & Runtime Status
          </h2>
          <div className="grid grid-cols-2 gap-2 font-mono-tc">
            <div className="p-2.5 rounded bg-[#070A12] border border-slate-800">
              <div className="text-[10px] text-slate-500">DATABASE</div>
              <div className="text-white mt-0.5">{runtime.databaseEngine || 'sqlite'}</div>
            </div>
            <div className="p-2.5 rounded bg-[#070A12] border border-slate-800">
              <div className="text-[10px] text-slate-500">AI HIGHLIGHT PROVIDER</div>
              <div className="text-white mt-0.5">{runtime.aiProvider || 'offline_heuristic'}</div>
            </div>
            <div className="p-2.5 rounded bg-[#070A12] border border-slate-800">
              <div className="text-[10px] text-slate-500">WHISPER ENGINE</div>
              <div className="text-white mt-0.5">{runtime.whisperEngine || 'auto'}</div>
            </div>
            <div className="p-2.5 rounded bg-[#070A12] border border-slate-800">
              <div className="text-[10px] text-slate-500">TRACKED RUNTIME AI COST</div>
              <div className="text-emerald-300 mt-0.5">${Number(aiUsage.total_cost_usd || 0).toFixed(4)} ({aiUsage.total_calls} calls)</div>
            </div>
          </div>
          {storageLocations.map((s) => (
            <div key={s.id as string} className="p-2.5 rounded bg-[#070A12] border border-slate-800 font-mono-tc">
              <div className="text-white font-semibold">{s.name as string} ({s.kind as string})</div>
              <div className="text-[11px] text-slate-400">{s.root_path as string}</div>
            </div>
          ))}
        </div>

        {/* Configurable NAS Folder Template */}
        <div className="hud-card p-4 space-y-2.5 text-xs">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Configurable NAS Episode Folder Template</h2>
          <textarea
            rows={9}
            disabled={!isAdmin}
            value={foldersText}
            onChange={(e) => setFoldersText(e.target.value)}
            className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 font-mono-tc disabled:opacity-60"
          />
          {isAdmin && (
            <button
              onClick={async () => {
                const list = foldersText.split('\n').map((s) => s.trim()).filter(Boolean);
                await api('/api/settings', { method: 'PATCH', body: { nasFolderTemplate: list } });
                playTone('success');
                setMsg('Saved NAS episode folder template.');
              }}
              className="px-4 py-1.5 rounded bg-sky-400 text-[#070A12] font-bold cursor-pointer"
            >
              Save Folder Template
            </button>
          )}
        </div>

        {/* Audit Trail */}
        <div className="hud-card p-4 space-y-2.5 text-xs">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-400" /> Security & Activity Audit Log
          </h2>
          {hasRole(user, ['admin', 'producer']) ? (
            <div className="space-y-1.5 max-h-64 overflow-y-auto font-mono-tc text-[11px]">
              {recentAudit.map((a) => (
                <div key={a.id as string} className="pb-1.5 border-b border-slate-800/70">
                  <span className="text-sky-400">[{a.action as string}]</span>{' '}
                  <span className="text-slate-200">{a.summary as string}</span>
                  <div className="text-[10px] text-slate-500">{(a.actor_name as string) || 'System'} · {new Date(a.created_at as string).toLocaleString()}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-slate-500">Full audit logs are restricted to Administrators and Producers.</div>
          )}
        </div>
      </div>
    </div>
  );
}

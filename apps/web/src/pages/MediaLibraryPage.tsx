import React, { useEffect, useState } from 'react';
import { HardDrive, Play, Search, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import { Select } from '../components/Select';
import { api, formatBytes, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

export function MediaLibraryPage({ user, onNavigate }: { user: AuthUser; onNavigate: (next: RouteState) => void }) {
  const [media, setMedia] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [verFilter, setVerFilter] = useState('');
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [msg, setMsg] = useState('');

  async function load() {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (roleFilter) qs.set('role', roleFilter);
    if (verFilter) qs.set('verification', verFilter);
    const res = await api<{ media: Array<Record<string, unknown>> }>(`/api/media?${qs.toString()}`);
    setMedia(res.media);
  }

  useEffect(() => {
    load();
  }, [roleFilter, verFilter]);

  const canManage = hasRole(user, ['admin', 'producer', 'camera_crew']);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Media Library</h1>
          <p className="text-xs text-slate-400 mt-0.5">All uploaded footage, edit cuts, clips, and graphics across your shows</p>
        </div>
        <span className="text-xs font-mono-tc text-slate-400">{media.length} file{media.length === 1 ? '' : 's'}</span>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="cursor-pointer p-0.5"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search file name or episode code..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 text-xs focus:outline-none focus:border-sky-400/60"
          />
        </div>
        <Select
          value={roleFilter}
          onChange={setRoleFilter}
          className="w-40"
          options={[
            { value: '', label: 'All Types' },
            { value: 'raw_camera', label: 'Raw Footage' },
            { value: 'audio', label: 'Audio' },
            { value: 'graphics', label: 'Graphics' },
            { value: 'review_proxy', label: 'Review Proxy' },
            { value: 'master_export', label: 'Edit Cut' },
            { value: 'clip_export', label: 'Clip Export' },
            { value: 'thumbnail', label: 'Thumbnail' },
          ]}
        />
        <Select
          value={verFilter}
          onChange={setVerFilter}
          className="w-40"
          options={[
            { value: '', label: 'All Statuses' },
            { value: 'received', label: 'Received' },
            { value: 'verified', label: 'Verified' },
            { value: 'backed_up', label: 'Backed Up' },
            { value: 'unverified', label: 'Unverified' },
          ]}
        />
        <button onClick={load} className="px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 border border-white/[0.08] text-xs text-slate-200 cursor-pointer">
          Search
        </button>
      </div>

      <div className="hud-card overflow-x-auto">
        {media.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            <HardDrive className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No media files found. Open any Episode → <strong>02 Footage</strong> to upload footage.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] text-slate-400">
                <th className="p-3.5 text-left font-medium">File</th>
                <th className="p-3.5 text-left font-medium">Episode</th>
                <th className="p-3.5 text-left font-medium">Type</th>
                <th className="p-3.5 text-left font-medium">Details</th>
                <th className="p-3.5 text-left font-medium">Status</th>
                <th className="p-3.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {media.map((m) => (
                <tr key={m.id as string} className="border-b border-white/[0.05] hover:bg-white/[0.02]">
                  <td className="p-3.5">
                    <div className="font-medium text-white">{m.file_name as string}</div>
                  </td>
                  <td className="p-3.5">
                    <button
                      onClick={() => onNavigate({ page: 'episodes', episodeId: m.episode_id as string, episodeTab: 'footage' })}
                      className="font-mono-tc font-semibold hover:underline cursor-pointer"
                      style={{ color: m.brand_color as string }}
                    >
                      {m.episode_code as string}
                    </button>
                  </td>
                  <td className="p-3.5 text-slate-300">{prettyStatus(m.asset_role as string)}</td>
                  <td className="p-3.5 font-mono-tc text-slate-400">
                    {formatBytes(m.file_size_bytes as number)}
                    {m.width ? ` · ${m.width}×${m.height}` : ''}
                    {m.duration_seconds ? ` · ${Number(m.duration_seconds).toFixed(1)}s` : ''}
                  </td>
                  <td className="p-3.5">
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${statusColor(m.verification_status as string)}`}>
                      {prettyStatus(m.verification_status as string)}
                    </span>
                    {Boolean(m.proxy_asset_id) && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">Proxy Ready</span>
                    )}
                  </td>
                  <td className="p-3.5 text-right space-x-1.5">
                    {(String(m.mime_type || '').startsWith('video/') || String(m.mime_type || '').startsWith('image/')) && (
                      <button
                        onClick={() => setPreview(m)}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Preview
                      </button>
                    )}
                    {Boolean(m.width) && !m.proxy_asset_id && (
                      <button
                        onClick={async () => {
                          await api(`/api/media/${m.id}/proxy`, { method: 'POST' });
                          playTone('tick');
                          setMsg(`Queued playback proxy for ${m.file_name}`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/18 hover:bg-sky-500/28 text-sky-300 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" /> Make Proxy
                      </button>
                    )}
                    {canManage && m.verification_status !== 'backed_up' && (
                      <button
                        onClick={async () => {
                          await api(`/api/media/${m.id}/backup`, { method: 'PATCH' });
                          playTone('success');
                          setMsg(`Confirmed backup for ${m.file_name}`);
                          load();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-300 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" /> Confirm Backup
                      </button>
                    )}
                    {canManage && (
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Remove "${m.file_name}" from Media Library? The original file on disk is kept safe.`)) return;
                          await api(`/api/media/${m.id}`, { method: 'DELETE' });
                          playTone('tick');
                          setMsg(`Removed "${m.file_name}" from list`);
                          load();
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 align-middle cursor-pointer"
                        title="Remove from list (keeps original file)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Secure Authenticated Media Preview Modal */}
      {preview && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="hud-card w-full max-w-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-sm text-white">{preview.file_name as string}</div>
                <div className="text-[11px] font-mono-tc text-slate-400">
                  SHA-256: {String(preview.sha256_checksum || '—')}
                </div>
              </div>
              <button onClick={() => setPreview(null)} className="p-1.5 rounded bg-slate-800 text-slate-300 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {String(preview.mime_type || '').startsWith('video/') ? (
              <video
                controls
                autoPlay
                src={`/api/media/${preview.id}/stream?preferProxy=true`}
                className="w-full max-h-[65vh] rounded bg-black"
              />
            ) : (
              <img src={`/api/media/${preview.id}/stream`} alt={preview.file_name as string} className="w-full max-h-[65vh] object-contain rounded bg-black" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

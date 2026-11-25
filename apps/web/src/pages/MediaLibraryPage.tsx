import React, { useEffect, useState } from 'react';
import { HardDrive, Play, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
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
    <div className="space-y-4 max-w-[1550px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-display uppercase tracking-widest text-sky-400 font-bold">
            6-Bay NAS Vault & Proxy Index
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Media Library</h1>
        </div>
        <span className="text-xs font-mono-tc text-slate-400">{media.length} indexed assets</span>
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300">{msg}</div>}

      <div className="hud-card p-3 flex flex-wrap gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search filename, NAS path, or episode code..."
            className="w-full pl-8 pr-3 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs"
          />
        </div>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="px-3 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs">
          <option value="">All Roles</option>
          <option value="raw_camera">Raw Camera</option>
          <option value="audio">Audio</option>
          <option value="graphics">Graphics</option>
          <option value="review_proxy">Review Proxy</option>
          <option value="master_export">Master Export</option>
          <option value="clip_export">Clip Export</option>
          <option value="thumbnail">Thumbnail</option>
        </select>
        <select value={verFilter} onChange={(e) => setVerFilter(e.target.value)} className="px-3 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs">
          <option value="">All Verification</option>
          <option value="received">Received</option>
          <option value="verified">SHA-256 Verified</option>
          <option value="backed_up">Backed Up</option>
          <option value="unverified">Unverified</option>
        </select>
        <button onClick={load} className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer">
          Search
        </button>
      </div>

      <div className="hud-card overflow-x-auto">
        {media.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <HardDrive className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            No indexed media assets yet. Open an Episode Workspace → Footage Handover to upload or register NAS footage.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="p-3 text-left">Asset</th>
                <th className="p-3 text-left">Episode</th>
                <th className="p-3 text-left">Role</th>
                <th className="p-3 text-left">Technical Metadata</th>
                <th className="p-3 text-left">Integrity</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {media.map((m) => (
                <tr key={m.id as string} className="border-b border-slate-800/60 hover:bg-slate-900/40">
                  <td className="p-3">
                    <div className="font-semibold text-white">{m.file_name as string}</div>
                    <div className="text-[10px] font-mono-tc text-slate-500 truncate max-w-xs">{m.relative_path as string}</div>
                  </td>
                  <td className="p-3">
                    <button
                      onClick={() => onNavigate({ page: 'episodes', episodeId: m.episode_id as string, episodeTab: 'media' })}
                      className="font-mono-tc font-bold hover:underline cursor-pointer"
                      style={{ color: m.brand_color as string }}
                    >
                      {m.episode_code as string}
                    </button>
                  </td>
                  <td className="p-3 text-slate-300">{prettyStatus(m.asset_role as string)}</td>
                  <td className="p-3 font-mono-tc text-slate-400">
                    {formatBytes(m.file_size_bytes as number)}
                    {m.width ? ` · ${m.width}×${m.height}` : ''}
                    {m.duration_seconds ? ` · ${Number(m.duration_seconds).toFixed(1)}s` : ''}
                  </td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(m.verification_status as string)}`}>
                      {prettyStatus(m.verification_status as string)}
                    </span>
                    {Boolean(m.proxy_asset_id) && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">Proxy Ready</span>
                    )}
                  </td>
                  <td className="p-3 text-right space-x-1.5">
                    {(String(m.mime_type || '').startsWith('video/') || String(m.mime_type || '').startsWith('image/')) && (
                      <button
                        onClick={() => setPreview(m)}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Preview
                      </button>
                    )}
                    {Boolean(m.width) && !m.proxy_asset_id && (
                      <button
                        onClick={async () => {
                          await api(`/api/media/${m.id}/proxy`, { method: 'POST' });
                          playTone('tick');
                          setMsg(`Queued H.264 proxy transcode for ${m.file_name}`);
                        }}
                        className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" /> Proxy
                      </button>
                    )}
                    {canManage && m.verification_status !== 'backed_up' && (
                      <button
                        onClick={async () => {
                          await api(`/api/media/${m.id}/backup`, { method: 'PATCH' });
                          playTone('success');
                          setMsg(`Verified independent backup for ${m.file_name}`);
                          load();
                        }}
                        className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" /> Backup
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

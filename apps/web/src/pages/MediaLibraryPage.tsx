import React, { useEffect, useState } from 'react';
import { Film, HardDrive, Play, Search, ShieldCheck, Trash2, X } from 'lucide-react';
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
    <div className="space-y-6 max-w-[1440px] mx-auto page-enter">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">Media library</h1>
          <p className="text-[13px] text-[#A1A1A6] mt-1">All uploaded footage, edit cuts, clips, and graphics across your shows</p>
        </div>
        <span className="text-[12px] font-mono-tc text-[#85858B]">{media.length} file{media.length === 1 ? '' : 's'}</span>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[12px] text-[#EDEDED] flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-[#85858B] hover:text-[#EDEDED] cursor-pointer p-0.5"><X className="w-3.5 h-3.5" strokeWidth={1.5} /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-[#85858B] absolute left-3 top-2.5" strokeWidth={1.5} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search file name or episode code..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#19191B] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
          />
        </div>
        <Select
          value={roleFilter}
          onChange={setRoleFilter}
          className="w-40"
          options={[
            { value: '', label: 'All types' },
            { value: 'raw_camera', label: 'Raw footage' },
            { value: 'audio', label: 'Audio' },
            { value: 'graphics', label: 'Graphics' },
            { value: 'review_proxy', label: 'Review proxy' },
            { value: 'master_export', label: 'Edit cut' },
            { value: 'clip_export', label: 'Clip export' },
            { value: 'thumbnail', label: 'Thumbnail' },
          ]}
        />
        <Select
          value={verFilter}
          onChange={setVerFilter}
          className="w-40"
          options={[
            { value: '', label: 'All statuses' },
            { value: 'received', label: 'Received' },
            { value: 'verified', label: 'Verified' },
            { value: 'backed_up', label: 'Backed up' },
            { value: 'unverified', label: 'Unverified' },
          ]}
        />
        <button onClick={load} className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] cursor-pointer">
          Search
        </button>
      </div>

      <div className="hud-card overflow-x-auto">
        {media.length === 0 ? (
          <div className="p-12 text-center text-[13px] text-[#85858B]">
            <HardDrive className="w-7 h-7 mx-auto mb-2 text-[#606066]" strokeWidth={1.5} />
            No media files found. Open any Episode → <span className="text-[#EDEDED] font-medium">02 Footage</span> to upload footage.
          </div>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-[rgba(237,237,237,0.08)] text-[#85858B] text-[12px]">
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
                <tr key={m.id as string} className="border-b border-[rgba(237,237,237,0.06)] hover:bg-white/[0.015]">
                  <td className="p-3.5">
                    <div className="font-medium text-[#EDEDED]">{m.file_name as string}</div>
                  </td>
                  <td className="p-3.5">
                    <button
                      onClick={() => onNavigate({ page: 'episodes', episodeId: m.episode_id as string, episodeTab: 'footage' })}
                      className="inline-flex items-center gap-1.5 font-mono-tc text-[12px] font-medium text-[#EDEDED] hover:underline cursor-pointer"
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: m.brand_color as string }} />
                      {m.episode_code as string}
                    </button>
                  </td>
                  <td className="p-3.5 text-[#A1A1A6]">{prettyStatus(m.asset_role as string)}</td>
                  <td className="p-3.5 font-mono-tc text-[12px] text-[#85858B]">
                    {formatBytes(m.file_size_bytes as number)}
                    {m.width ? ` · ${m.width}×${m.height}` : ''}
                    {m.duration_seconds ? ` · ${Number(m.duration_seconds).toFixed(1)}s` : ''}
                  </td>
                  <td className="p-3.5">
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(m.verification_status as string)}`}>
                      {prettyStatus(m.verification_status as string)}
                    </span>
                    {Boolean(m.proxy_asset_id) && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[#A1A1A6] text-[10px]">Proxy ready</span>
                    )}
                  </td>
                  <td className="p-3.5 text-right space-x-1.5">
                    {(String(m.mime_type || '').startsWith('video/') || String(m.mime_type || '').startsWith('image/')) && (
                      <button
                        onClick={() => setPreview(m)}
                        className="h-7 px-2.5 rounded-md btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" strokeWidth={1.5} /> Preview
                      </button>
                    )}
                    {Boolean(m.width) && !m.proxy_asset_id && (
                      <button
                        onClick={async () => {
                          await api(`/api/media/${m.id}/proxy`, { method: 'POST' });
                          playTone('tick');
                          setMsg(`Queued playback proxy for ${m.file_name}`);
                        }}
                        className="h-7 px-2.5 rounded-md btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Film className="w-3 h-3 text-[#85858B]" strokeWidth={1.5} /> Make proxy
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
                        className="h-7 px-2.5 rounded-md btn-secondary text-[#4CC38A] text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" strokeWidth={1.5} /> Confirm backup
                      </button>
                    )}
                    {canManage && (
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Remove "${m.file_name}" from Media library? The original file on disk is kept safe.`)) return;
                          await api(`/api/media/${m.id}`, { method: 'DELETE' });
                          playTone('tick');
                          setMsg(`Removed "${m.file_name}" from list`);
                          load();
                        }}
                        className="p-1.5 rounded-md text-[#85858B] hover:text-[#E5484D] hover:bg-[#E5484D]/10 align-middle cursor-pointer transition-colors"
                        title="Remove from list (keeps original file)"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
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
          <div className="hud-card w-full max-w-3xl p-4 space-y-3 bg-[#19191B]">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-[14px] text-[#EDEDED]">{preview.file_name as string}</div>
                <div className="text-[11px] font-mono-tc text-[#85858B]">
                  SHA-256: {String(preview.sha256_checksum || '—')}
                </div>
              </div>
              <button onClick={() => setPreview(null)} className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
            {String(preview.mime_type || '').startsWith('video/') ? (
              <video
                controls
                autoPlay
                src={`/api/media/${preview.id}/stream?preferProxy=true`}
                className="w-full max-h-[65vh] rounded-lg bg-[#0F0F10]"
              />
            ) : (
              <img src={`/api/media/${preview.id}/stream`} alt={preview.file_name as string} className="w-full max-h-[65vh] object-contain rounded-lg bg-[#0F0F10]" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

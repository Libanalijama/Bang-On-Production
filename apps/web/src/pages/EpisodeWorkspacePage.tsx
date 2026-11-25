import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  ClipboardCopy,
  FileVideo,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Scissors,
  ShieldCheck,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import { api, formatBytes, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface Props {
  user: AuthUser;
  episodeId: string;
  initialTab?: string;
  onNavigate: (next: RouteState) => void;
}

export function EpisodeWorkspacePage({ user, episodeId, initialTab, onNavigate }: Props) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [team, setTeam] = useState<Array<{ id: string; name: string; roles: string[] }>>([]);
  const [tab, setTab] = useState(initialTab || 'overview');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [aiBrief, setAiBrief] = useState<{ markdown: string } | null>(null);

  // Handover form state
  const [cameraCount, setCameraCount] = useState(3);
  const [audioCount, setAudioCount] = useState(4);
  const [prodNotes, setProdNotes] = useState('');
  const [missingNotes, setMissingNotes] = useState('');
  const [hasMissing, setHasMissing] = useState(false);

  // Media upload / register
  const [uploadRole, setUploadRole] = useState('raw_camera');
  const [camSource, setCamSource] = useState('CAM-A');
  const [uploading, setUploading] = useState(false);

  // Version submission
  const [verAssetId, setVerAssetId] = useState('');
  const [verDelId, setVerDelId] = useState('');
  const [verNotes, setVerNotes] = useState('');

  // Packaging form
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgTags, setPkgTags] = useState('');
  const [thumbLabel, setThumbLabel] = useState('Option A — Main');
  const [thumbAssetId, setThumbAssetId] = useState('');

  async function load() {
    setErr('');
    try {
      const [ws, tm] = await Promise.all([
        api<Record<string, unknown>>(`/api/episodes/${episodeId}`),
        api<{ users: Array<{ id: string; name: string; roles: string[] }> }>('/api/team'),
      ]);
      setData(ws);
      setTeam(tm.users);
      const ho = ws.handover as Record<string, unknown> | null;
      if (ho) {
        setCameraCount(Number(ho.camera_count || 3));
        setAudioCount(Number(ho.audio_track_count || 4));
        setProdNotes(String(ho.production_notes || ''));
        setMissingNotes(String(ho.missing_items_notes || ''));
        setHasMissing(ho.status === 'missing_items');
      }
      const dels = (ws.deliverables as Array<Record<string, unknown>>) || [];
      const mainDel = dels.find((d) => d.deliverable_type === 'long_form') || dels[0];
      if (mainDel && !verDelId) setVerDelId(mainDel.id as string);

      const pkgs = (ws.packaging as Array<Record<string, unknown>>) || [];
      const mainPkg = pkgs.find((p) => p.deliverable_type === 'long_form') || pkgs[0];
      if (mainPkg) {
        setPkgTitle(String(mainPkg.primary_title || ''));
        setPkgDesc(String(mainPkg.description || ''));
        setPkgTags(JSON.parse(String(mainPkg.hashtags_json || '[]')).join(', '));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load episode');
    }
  }

  useEffect(() => {
    load();
  }, [episodeId]);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  if (!data) {
    return <div className="p-6 text-sm text-slate-400">{err || 'Loading Episode Workspace...'}</div>;
  }

  const ep = data.episode as Record<string, unknown>;
  const progress = data.progress as {
    percent: number;
    stages: Array<{ key: string; label: string; state: string; detail: string; tabTarget: string }>;
  };
  const handover = data.handover as Record<string, unknown> | null;
  const media = (data.media as Array<Record<string, unknown>>) || [];
  const deliverables = (data.deliverables as Array<Record<string, unknown>>) || [];
  const versions = (data.versions as Array<Record<string, unknown>>) || [];
  const clips = (data.clips as Array<Record<string, unknown>>) || [];
  const thumbnails = (data.thumbnails as Array<Record<string, unknown>>) || [];
  const publications = (data.publications as Array<Record<string, unknown>>) || [];
  const activity = (data.activity as Array<Record<string, unknown>>) || [];

  const isProducer = hasRole(user, ['admin', 'producer']);
  const canHandover = hasRole(user, ['admin', 'producer', 'camera_crew']);
  const canEdit = hasRole(user, ['admin', 'producer', 'editor']);

  async function flash(text: string, tone: 'success' | 'tick' = 'success') {
    setMsg(text);
    playTone(tone);
    await load();
  }

  async function updateEpisodePatch(patch: Record<string, unknown>) {
    setErr('');
    try {
      await api(`/api/episodes/${episodeId}`, { method: 'PATCH', body: patch });
      await flash('Episode updated');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Update failed');
    }
  }

  async function createNasFolders() {
    setErr('');
    try {
      const res = await api<{ folders: string[] }>(`/api/episodes/${episodeId}/nas-folders`, { method: 'POST' });
      await flash(`Created ${res.folders.length} NAS episode folders on storage.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to create folders');
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('episode_id', episodeId);
      fd.append('asset_role', uploadRole);
      fd.append('camera_source', camSource);
      fd.append('file', file);
      await api('/api/media/upload', { method: 'POST', body: fd, isFormData: true });
      await flash(`Uploaded & SHA-256 indexed ${file.name}`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function saveHandover(confirm: boolean) {
    setErr('');
    try {
      await api(`/api/episodes/${episodeId}/handover`, {
        method: 'POST',
        body: {
          camera_count: Number(cameraCount),
          audio_track_count: Number(audioCount),
          production_notes: prodNotes,
          missing_items_notes: missingNotes,
          has_missing_items: hasMissing,
          confirm_handover: confirm,
        },
      });
      await flash(confirm ? 'Footage handover confirmed & team notified' : 'Handover draft saved');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Handover update failed');
    }
  }

  async function verifyHandover() {
    setErr('');
    try {
      const res = await api<{ verifiedCount: number }>(`/api/episodes/${episodeId}/handover/verify`, { method: 'POST' });
      await flash(`Verified SHA-256 checksums for ${res.verifiedCount} footage files!`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Verification failed');
    }
  }

  async function submitNewVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!verDelId || !verAssetId) return setErr('Select both a deliverable and a video asset');
    setErr('');
    try {
      await api(`/api/deliverables/${verDelId}/versions`, {
        method: 'POST',
        body: { media_asset_id: verAssetId, change_notes: verNotes },
      });
      setVerNotes('');
      await flash('New immutable video version submitted for review!');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Version submission failed');
    }
  }

  async function triggerClipFactory() {
    setErr('');
    try {
      await api(`/api/episodes/${episodeId}/generate-clips`, { method: 'POST', body: {} });
      await flash('Queued Clip Factory job! Track live progress in Short-Form Studio.');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not start Clip Factory');
    }
  }

  async function loadAiBrief() {
    const res = await api<{ markdown: string }>(`/api/episodes/${episodeId}/ai-brief`);
    setAiBrief(res);
  }

  async function savePackaging(approve: boolean) {
    const mainDel = deliverables.find((d) => d.deliverable_type === 'long_form') || deliverables[0];
    if (!mainDel) return;
    setErr('');
    try {
      await api(`/api/deliverables/${mainDel.id}/packaging`, {
        method: 'PATCH',
        body: {
          primary_title: pkgTitle,
          description: pkgDesc,
          hashtags: pkgTags.split(',').map((t) => t.trim()).filter(Boolean),
          approve_packaging: approve,
        },
      });
      await flash(approve ? 'Packaging approved!' : 'Packaging saved');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Packaging save failed');
    }
  }

  async function addThumbnailOption() {
    const thumbDel = deliverables.find((d) => d.deliverable_type === 'thumbnail') || deliverables[0];
    if (!thumbDel) return;
    setErr('');
    try {
      await api(`/api/deliverables/${thumbDel.id}/thumbnails`, {
        method: 'POST',
        body: { label: thumbLabel, media_asset_id: thumbAssetId || null },
      });
      await flash('Thumbnail option added');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Thumbnail error');
    }
  }

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'handover', label: 'Footage Handover' },
    { id: 'media', label: `Media (${media.length})` },
    { id: 'versions', label: `Versions (${versions.length})` },
    { id: 'clips', label: `Clips (${clips.length})` },
    { id: 'packaging', label: 'Packaging & Thumbnails' },
    { id: 'publishing', label: `Publishing & Log (${publications.length})` },
  ];

  return (
    <div className="space-y-4 max-w-[1550px] mx-auto">
      {/* Header */}
      <div className="hud-card p-4 border-t-2" style={{ borderTopColor: ep.brand_color as string }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <button
              onClick={() => onNavigate({ page: 'episodes' })}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1 mb-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Episodes
            </button>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono-tc text-sm font-bold px-2 py-0.5 rounded" style={{ backgroundColor: `${ep.brand_color as string}22`, color: ep.brand_color as string }}>
                {ep.code as string}
              </span>
              <h1 className="font-display text-xl font-bold text-white">{ep.title as string}</h1>
              <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusColor(ep.status as string)}`}>
                {prettyStatus(ep.status as string)}
              </span>
            </div>
            <div className="text-xs text-slate-400 mt-1 font-mono-tc">
              {ep.show_title as string} · {ep.season_title as string} · NAS: {ep.nas_folder_path as string}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                onClick={triggerClipFactory}
                className="px-3 py-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Generate Clips
              </button>
            )}
            <button
              onClick={loadAiBrief}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5 text-sky-400" /> AI Agent Brief
            </button>
          </div>
        </div>

        {/* Interactive 8-Node Production Progression Map */}
        <div className="mt-4 pt-4 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-[11px] mb-2">
            <span className="font-display uppercase tracking-wider text-slate-400 font-bold">
              Interactive Production Progression Map
            </span>
            <span className="font-mono-tc font-bold text-white">{progress.percent}% Complete</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {progress.stages.map((st, idx) => (
              <button
                key={st.key}
                onClick={() => setTab(st.tabTarget)}
                title={st.detail}
                className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                  st.state === 'completed'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : st.state === 'active'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                      : st.state === 'blocked'
                        ? 'bg-rose-500/15 border-rose-500/50 text-rose-200'
                        : 'bg-[#080D18] border-slate-800 text-slate-500 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono-tc">
                  <span>0{idx + 1}</span>
                  {st.state === 'completed' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                </div>
                <div className="font-display font-bold text-[11px] mt-0.5 truncate">{st.label}</div>
                <div className="text-[10px] opacity-80 truncate">{st.detail}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">{err}</div>}

      {/* AI Brief Drawer */}
      {aiBrief && (
        <div className="hud-card p-4 border-l-2 border-l-sky-400">
          <div className="flex items-center justify-between mb-2">
            <span className="font-display text-xs uppercase tracking-wider font-bold text-sky-300">
              Structured AI Editing Brief (Claude Code / Codex / Gemini)
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => navigator.clipboard.writeText(aiBrief.markdown)}
                className="px-2.5 py-1 rounded bg-sky-500/20 text-sky-200 text-xs flex items-center gap-1 cursor-pointer"
              >
                <ClipboardCopy className="w-3 h-3" /> Copy Markdown
              </button>
              <button onClick={() => setAiBrief(null)} className="px-2 py-1 rounded bg-slate-800 text-xs cursor-pointer">
                Close
              </button>
            </div>
          </div>
          <pre className="p-3 rounded bg-[#070A12] border border-slate-800 text-[11px] font-mono-tc text-slate-300 whitespace-pre-wrap max-h-60 overflow-y-auto">
            {aiBrief.markdown}
          </pre>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-800 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              tab === t.id ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 hud-card p-4 space-y-4">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Assignment & Editing Brief</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-[10px] uppercase tracking-wider text-slate-400">Assigned Editor</label>
                <select
                  disabled={!isProducer}
                  value={(ep.assigned_editor_id as string) || ''}
                  onChange={(e) => updateEpisodePatch({ assigned_editor_id: e.target.value || null })}
                  className="mt-1 w-full px-2.5 py-2 rounded bg-[#070A12] border border-slate-700 disabled:opacity-60"
                >
                  <option value="">Unassigned</option>
                  {team.filter((u) => u.roles.includes('editor') || u.roles.includes('producer')).map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-wider text-slate-400">Episode Status</label>
                <select
                  value={ep.status as string}
                  onChange={(e) => updateEpisodePatch({ status: e.target.value })}
                  className="mt-1 w-full px-2.5 py-2 rounded bg-[#070A12] border border-slate-700"
                >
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
                    'on_hold',
                  ].map((s) => (
                    <option key={s} value={s}>{prettyStatus(s)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-wider text-slate-400">Edit Deadline</label>
                <input
                  type="date"
                  disabled={!isProducer}
                  value={ep.edit_deadline ? String(ep.edit_deadline).slice(0, 10) : ''}
                  onChange={(e) => updateEpisodePatch({ edit_deadline: e.target.value ? new Date(e.target.value).toISOString() : null })}
                  className="mt-1 w-full px-2.5 py-2 rounded bg-[#070A12] border border-slate-700 disabled:opacity-60"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-slate-400">Editing Instructions</label>
              <textarea
                rows={4}
                defaultValue={String(ep.editing_instructions || '')}
                onBlur={(e) => {
                  if (e.target.value !== ep.editing_instructions) {
                    updateEpisodePatch({ editing_instructions: e.target.value });
                  }
                }}
                className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs"
              />
            </div>
          </div>

          <div className="lg:col-span-5 hud-card p-4 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Independent Deliverables ({deliverables.length})
            </h2>
            <p className="text-[11px] text-slate-400">
              Each deliverable tracks its own status and approval history. Approving the full episode never auto-approves clips or thumbnails.
            </p>
            <div className="space-y-2">
              {deliverables.map((d) => (
                <div key={d.id as string} className="p-2.5 rounded-lg bg-[#080D18] border border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">{d.title as string}</div>
                    <div className="text-[10px] font-mono-tc text-slate-400">
                      {prettyStatus(d.deliverable_type as string)} · {d.aspect_ratio as string} {d.is_required ? '· Required' : ''}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(d.status as string)}`}>
                    {prettyStatus(d.status as string)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FOOTAGE HANDOVER */}
      {tab === 'handover' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 hud-card p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-sky-400" /> Camera Crew Footage Handover
              </h2>
              {handover && (
                <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(handover.status as string)}`}>
                  {prettyStatus(handover.status as string)}
                </span>
              )}
            </div>

            <div className="p-3 rounded-lg bg-[#070A12] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono-tc text-slate-300 truncate">{ep.nas_folder_path as string}</span>
              {canHandover && (
                <button
                  onClick={createNasFolders}
                  className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-sky-400" /> Auto-Create NAS Folders
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>
                <span className="text-[10px] uppercase text-slate-400">Camera Angles</span>
                <input type="number" min={0} value={cameraCount} onChange={(e) => setCameraCount(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
              </label>
              <label>
                <span className="text-[10px] uppercase text-slate-400">Audio Recordings</span>
                <input type="number" min={0} value={audioCount} onChange={(e) => setAudioCount(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-[10px] uppercase text-slate-400">Production / Camera Notes</span>
              <textarea rows={2} value={prodNotes} onChange={(e) => setProdNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700" placeholder="Sync clap timecodes, camera card notes, audio mic assignments..." />
            </label>

            <label className="flex items-center gap-2 text-xs text-amber-300">
              <input type="checkbox" checked={hasMissing} onChange={(e) => setHasMissing(e.target.checked)} />
              Flag missing camera cards or audio files
            </label>
            {hasMissing && (
              <textarea
                rows={2}
                value={missingNotes}
                onChange={(e) => setMissingNotes(e.target.value)}
                placeholder="Describe missing camera angle or audio track..."
                className="w-full px-3 py-2 rounded bg-[#070A12] border border-rose-500/50 text-xs"
              />
            )}

            {canHandover && (
              <div className="flex flex-wrap gap-2 pt-2">
                <button onClick={() => saveHandover(false)} className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer">
                  Save Draft
                </button>
                <button onClick={() => saveHandover(true)} className="px-3.5 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-bold text-xs cursor-pointer">
                  Confirm Handover Complete
                </button>
                <button onClick={verifyHandover} className="px-3.5 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                  <ShieldCheck className="w-4 h-4" /> Verify SHA-256 Checksums
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 hud-card p-4 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-emerald-400" /> Upload Media Into Episode Vault
            </h2>
            <p className="text-xs text-slate-400">
              Uploaded files are automatically placed into the matching NAS folder, probed via <code>ffprobe</code>, and hashed with SHA-256.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <select value={uploadRole} onChange={(e) => setUploadRole(e.target.value)} className="px-2.5 py-2 rounded bg-[#070A12] border border-slate-700">
                <option value="raw_camera">01 Raw Footage</option>
                <option value="audio">02 Audio Stem</option>
                <option value="screen_recording">Screen Recording</option>
                <option value="graphics">03 Graphics</option>
                <option value="project_file">04 Editing Project</option>
                <option value="master_export">06 Final Export / Cut</option>
                <option value="thumbnail">08 Thumbnail</option>
              </select>
              <input value={camSource} onChange={(e) => setCamSource(e.target.value)} placeholder="Source (e.g. CAM-A)" className="px-2.5 py-2 rounded bg-[#070A12] border border-slate-700" />
            </div>
            <label className="block border border-dashed border-slate-700 hover:border-sky-400 rounded-lg p-6 text-center cursor-pointer transition">
              <input type="file" onChange={handleFileUpload} className="hidden" disabled={uploading} />
              <Upload className="w-6 h-6 mx-auto text-sky-400 mb-1.5" />
              <div className="text-xs font-semibold text-white">{uploading ? 'Uploading & computing SHA-256...' : 'Click to upload video, audio, or image file'}</div>
            </label>
          </div>
        </div>
      )}

      {/* TAB 3: MEDIA FILES */}
      {tab === 'media' && (
        <div className="hud-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Episode Media Assets</h2>
            <button onClick={() => setTab('handover')} className="text-xs text-sky-400 hover:underline cursor-pointer">
              + Upload / Handover More
            </button>
          </div>
          {media.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">No media files indexed yet. Use Footage Handover to upload or link NAS files.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                    <th className="py-2 text-left">File</th>
                    <th className="py-2 text-left">Role / Source</th>
                    <th className="py-2 text-left">Specs</th>
                    <th className="py-2 text-left">Verification</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {media.map((m) => (
                    <tr key={m.id as string} className="border-b border-slate-800/60">
                      <td className="py-2.5">
                        <div className="font-medium text-white">{m.file_name as string}</div>
                        <div className="text-[10px] font-mono-tc text-slate-500 truncate max-w-xs">
                          SHA256: {m.sha256_checksum ? `${String(m.sha256_checksum).slice(0, 14)}…` : 'pending'}
                        </div>
                      </td>
                      <td className="py-2.5 text-slate-300">
                        {prettyStatus(m.asset_role as string)} {m.camera_source ? `· ${m.camera_source}` : ''}
                      </td>
                      <td className="py-2.5 font-mono-tc text-slate-400">
                        {formatBytes(m.file_size_bytes as number)}
                        {m.width ? ` · ${m.width}x${m.height}` : ''}
                        {m.fps ? ` @ ${m.fps}fps` : ''}
                      </td>
                      <td className="py-2.5">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(m.verification_status as string)}`}>
                          {prettyStatus(m.verification_status as string)}
                        </span>
                      </td>
                      <td className="py-2.5 text-right space-x-1.5">
                        {Boolean(m.width) && !m.proxy_asset_id && (
                          <button
                            onClick={async () => {
                              await api(`/api/media/${m.id}/proxy`, { method: 'POST' });
                              await flash('Queued H.264 proxy transcode job');
                            }}
                            className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 text-[11px] cursor-pointer"
                          >
                            Generate Proxy
                          </button>
                        )}
                        {m.verification_status !== 'backed_up' && canHandover && (
                          <button
                            onClick={async () => {
                              await api(`/api/media/${m.id}/backup`, { method: 'PATCH' });
                              await flash('Marked off-NAS backup verified');
                            }}
                            className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px] cursor-pointer"
                          >
                            Verify Backup
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: VERSIONS & REVIEW */}
      {tab === 'versions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 hud-card p-4 space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Version Stacks</h2>
            {versions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">No video cuts submitted yet. Upload a cut file and submit V1 on the right.</div>
            ) : (
              versions.map((v) => (
                <div key={v.id as string} className="p-3 rounded-lg bg-[#080D18] border border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tc text-xs font-bold text-sky-400">V{v.version_number as number}</span>
                      <span className="text-xs font-semibold text-white">{v.label as string}</span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] ${statusColor(v.approval_status as string)}`}>
                        {prettyStatus(v.approval_status as string)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {v.deliverable_title as string} · By {(v.uploader_name as string) || 'Worker'} · {v.open_comments as number} open / {v.total_comments as number} comments
                    </div>
                  </div>
                  <button
                    onClick={() => onNavigate({ page: 'reviews', deliverableId: v.deliverable_id as string, versionId: v.id as string })}
                    className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" /> Open Review
                  </button>
                </div>
              ))
            )}
          </div>

          {canEdit && (
            <form onSubmit={submitNewVersion} className="lg:col-span-5 hud-card p-4 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
                <FileVideo className="w-4 h-4 text-sky-400" /> Submit New Cut Version
              </h2>
              <p className="text-[11px] text-slate-400">
                Creates a new immutable version (V1, V2, V3...). Older versions and their timestamped comments are permanently preserved.
              </p>
              <select value={verDelId} onChange={(e) => setVerDelId(e.target.value)} className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs">
                {deliverables.filter((d) => d.deliverable_type !== 'thumbnail').map((d) => (
                  <option key={d.id as string} value={d.id as string}>{d.title as string}</option>
                ))}
              </select>
              <select value={verAssetId} onChange={(e) => setVerAssetId(e.target.value)} className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs">
                <option value="">Select indexed video asset...</option>
                {media.filter((m) => Boolean(m.width)).map((m) => (
                  <option key={m.id as string} value={m.id as string}>{m.file_name as string} ({prettyStatus(m.asset_role as string)})</option>
                ))}
              </select>
              <textarea
                rows={2}
                value={verNotes}
                onChange={(e) => setVerNotes(e.target.value)}
                placeholder="Change notes (what changed in this revision)..."
                className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs"
              />
              <button type="submit" className="w-full py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-bold text-xs cursor-pointer">
                Submit Version for Review
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB 5: CLIPS */}
      {tab === 'clips' && (
        <div className="hud-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Scissors className="w-4 h-4 text-violet-400" /> Episode Short-Form Clips
            </h2>
            <button onClick={() => onNavigate({ page: 'short-form' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
              Open Full Clip Factory →
            </button>
          </div>
          {clips.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No short-form clips yet. Click <strong>Generate Clips</strong> above or create a manual clip from a timestamp range in Reviews.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {clips.map((c) => (
                <div key={c.id as string} className="p-3 rounded-lg bg-[#080D18] border border-slate-800 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className={`px-2 py-0.5 rounded border text-[10px] ${statusColor(c.status as string)}`}>
                        {prettyStatus(c.status as string)}
                      </span>
                      <span className="font-display font-bold text-sm text-amber-300">{c.quality_score as number}/99</span>
                    </div>
                    <div className="text-xs font-semibold text-white mt-1.5">{c.suggested_title as string}</div>
                    <div className="text-[11px] font-mono-tc text-slate-400 mt-0.5">
                      {Number(c.start_seconds).toFixed(1)}s–{Number(c.end_seconds).toFixed(1)}s · {c.aspect_ratio as string} · {c.framing_mode as string}
                    </div>
                  </div>
                  <button
                    onClick={() => onNavigate({ page: 'short-form', clipId: c.id as string })}
                    className="w-full py-1.5 rounded bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 text-xs font-semibold cursor-pointer"
                  >
                    Open in Clip Editor
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: PACKAGING & THUMBNAILS */}
      {tab === 'packaging' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 hud-card p-4 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Title, Description & Metadata</h2>
            <input
              value={pkgTitle}
              onChange={(e) => setPkgTitle(e.target.value)}
              placeholder="Primary YouTube / Release Title"
              className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs"
            />
            <textarea
              rows={4}
              value={pkgDesc}
              onChange={(e) => setPkgDesc(e.target.value)}
              placeholder="Video description, timestamps, links..."
              className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs"
            />
            <input
              value={pkgTags}
              onChange={(e) => setPkgTags(e.target.value)}
              placeholder="Hashtags (comma separated: #BangOn, #Football)"
              className="w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 text-xs"
            />
            <div className="flex gap-2">
              <button onClick={() => savePackaging(false)} className="px-3.5 py-2 rounded bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer">
                Save Copy
              </button>
              {isProducer && (
                <button onClick={() => savePackaging(true)} className="px-3.5 py-2 rounded bg-emerald-400 text-[#070A12] text-xs font-bold cursor-pointer">
                  Approve Packaging
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 hud-card p-4 space-y-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-amber-400" /> Thumbnail Comparison & Approval
            </h2>
            <div className="flex gap-2 text-xs">
              <input value={thumbLabel} onChange={(e) => setThumbLabel(e.target.value)} placeholder="Option label" className="flex-1 px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700" />
              <select value={thumbAssetId} onChange={(e) => setThumbAssetId(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700">
                <option value="">Link image asset (optional)</option>
                {media.filter((m) => String(m.mime_type || '').startsWith('image/')).map((m) => (
                  <option key={m.id as string} value={m.id as string}>{m.file_name as string}</option>
                ))}
              </select>
              <button onClick={addThumbnailOption} className="px-3 py-1.5 rounded bg-sky-400 text-[#070A12] font-bold cursor-pointer">Add</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {thumbnails.map((th) => (
                <div key={th.id as string} className={`p-3 rounded-lg bg-[#080D18] border ${th.is_selected ? 'border-emerald-400' : 'border-slate-800'}`}>
                  {Boolean(th.image_url) && (
                    <img src={th.image_url as string} alt={th.label as string} className="w-full h-28 object-cover rounded mb-2 border border-slate-800" />
                  )}
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-semibold text-white">V{th.version_number as number} · {th.label as string}</span>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] ${statusColor(th.approval_status as string)}`}>
                      {prettyStatus(th.approval_status as string)}
                    </span>
                  </div>
                  {isProducer && th.approval_status !== 'approved' && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={async () => {
                          await api(`/api/thumbnails/${th.id}/decision`, { method: 'POST', body: { decision: 'approved' } });
                          await flash(`Approved thumbnail "${th.label}"`);
                        }}
                        className="flex-1 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        onClick={async () => {
                          await api(`/api/thumbnails/${th.id}/decision`, { method: 'POST', body: { decision: 'rejected' } });
                          await flash(`Rejected thumbnail "${th.label}"`, 'tick');
                        }}
                        className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 text-[11px] cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: PUBLISHING & AUDIT LOG */}
      {tab === 'publishing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 hud-card p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Scheduled & Published Posts</h2>
              <button onClick={() => onNavigate({ page: 'publishing' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
                Open Publishing Calendar →
              </button>
            </div>
            {publications.length === 0 ? (
              <div className="py-6 text-xs text-slate-500">No publications scheduled yet. Approve a video version first, then schedule it in Publishing Calendar.</div>
            ) : (
              publications.map((p) => (
                <div key={p.id as string} className="p-3 rounded-lg bg-[#080D18] border border-slate-800 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold text-white">{p.title as string}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] ${statusColor(p.status as string)}`}>{prettyStatus(p.status as string)}</span>
                  </div>
                  <div className="text-slate-400 mt-1">{p.account_name as string} · {new Date(p.scheduled_for as string).toLocaleString()}</div>
                  {Boolean(p.published_url) && (
                    <a href={p.published_url as string} target="_blank" rel="noreferrer" className="text-sky-400 underline mt-1 inline-block">
                      {p.published_url as string}
                    </a>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-6 hud-card p-4 space-y-2">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">Episode Audit Trail</h2>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {activity.map((a) => (
                <div key={a.id as string} className="text-xs pb-2 border-b border-slate-800/70">
                  <div className="text-slate-200">{a.summary as string}</div>
                  <div className="text-[10px] text-slate-500 font-mono-tc">
                    {(a.actor_name as string) || 'System'} · {new Date(a.created_at as string).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

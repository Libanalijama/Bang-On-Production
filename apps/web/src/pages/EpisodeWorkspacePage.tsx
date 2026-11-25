import React, { useEffect, useState } from 'react';
import {
  Archive,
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
  Trash2,
  Upload,
  Video,
  Wand2,
} from 'lucide-react';
import { Select } from '../components/Select';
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

  // Handover state
  const [cameraCount, setCameraCount] = useState(3);
  const [audioCount, setAudioCount] = useState(4);
  const [prodNotes, setProdNotes] = useState('');
  const [missingNotes, setMissingNotes] = useState('');
  const [hasMissing, setHasMissing] = useState(false);

  // Media upload
  const [uploadRole, setUploadRole] = useState('raw_camera');
  const [camSource, setCamSource] = useState('CAM-A');
  const [uploading, setUploading] = useState(false);

  // Version submission
  const [verAssetId, setVerAssetId] = useState('');
  const [verDelId, setVerDelId] = useState('');
  const [verNotes, setVerNotes] = useState('');

  // Packaging + AI SEO state
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgAltTitles, setPkgAltTitles] = useState<string[]>([]);
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgTags, setPkgTags] = useState('');
  const [pkgKeywords, setPkgKeywords] = useState('');
  const [generatingSeo, setGeneratingSeo] = useState(false);
  const [thumbLabel, setThumbLabel] = useState('Thumbnail Option A');
  const [thumbUploading, setThumbUploading] = useState(false);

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
        setPkgAltTitles(JSON.parse(String(mainPkg.alt_titles_json || '[]')));
        setPkgDesc(String(mainPkg.description || ''));
        setPkgTags(JSON.parse(String(mainPkg.hashtags_json || '[]')).join(', '));
        setPkgKeywords(JSON.parse(String(mainPkg.keywords_json || '[]')).join(', '));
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

  if (!data) return <div className="p-6 text-sm text-slate-400">{err || 'Loading episode...'}</div>;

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
  const mainDel = deliverables.find((d) => d.deliverable_type === 'long_form') || deliverables[0];

  async function flash(text: string, tone: 'success' | 'tick' = 'success') {
    setMsg(text);
    playTone(tone);
    await load();
  }

  async function updateEpisodePatch(patch: Record<string, unknown>) {
    setErr('');
    try {
      await api(`/api/episodes/${episodeId}`, { method: 'PATCH', body: patch });
      await flash('Saved');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Update failed');
    }
  }

  async function archiveEpisode() {
    if (!window.confirm(`Archive episode ${ep.code}? Original NAS footage is never deleted.`)) return;
    await api(`/api/episodes/${episodeId}`, { method: 'DELETE' });
    playTone('tick');
    onNavigate({ page: 'episodes' });
  }

  async function createNasFolders() {
    setErr('');
    const res = await api<{ folders: string[] }>(`/api/episodes/${episodeId}/nas-folders`, { method: 'POST' });
    await flash(`Created ${res.folders.length} NAS folders`);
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
      await flash(`Uploaded ${file.name}`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  // Direct 1-click custom thumbnail upload (never AI-generated — user uploads their own!)
  async function handleThumbnailUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const thumbDel = deliverables.find((d) => d.deliverable_type === 'thumbnail') || mainDel;
    if (!thumbDel) return;
    setThumbUploading(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('episode_id', episodeId);
      fd.append('asset_role', 'thumbnail');
      fd.append('file', file);
      const up = await api<{ asset: { id: string } }>('/api/media/upload', { method: 'POST', body: fd, isFormData: true });
      await api(`/api/deliverables/${thumbDel.id}/thumbnails`, {
        method: 'POST',
        body: { label: thumbLabel || file.name, media_asset_id: up.asset.id },
      });
      await flash(`Uploaded thumbnail "${thumbLabel || file.name}"`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Thumbnail upload failed');
    } finally {
      setThumbUploading(false);
      e.target.value = '';
    }
  }

  async function generateAiSeo() {
    if (!mainDel) return;
    setGeneratingSeo(true);
    setErr('');
    try {
      const res = await api<{
        suggestion: {
          primary_title: string;
          alt_titles: string[];
          description: string;
          hashtags: string[];
          keywords: string[];
        };
      }>(`/api/deliverables/${mainDel.id}/packaging/ai-generate`, { method: 'POST' });
      const s = res.suggestion;
      setPkgTitle(s.primary_title);
      setPkgAltTitles(s.alt_titles || []);
      setPkgDesc(s.description);
      setPkgTags((s.hashtags || []).join(', '));
      setPkgKeywords((s.keywords || []).join(', '));
      playTone('success');
      setMsg('AI SEO suggestions generated — review, tweak if needed, and click Save or Approve.');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'AI SEO generation failed');
    } finally {
      setGeneratingSeo(false);
    }
  }

  async function savePackaging(approve: boolean) {
    if (!mainDel) return;
    setErr('');
    try {
      await api(`/api/deliverables/${mainDel.id}/packaging`, {
        method: 'PATCH',
        body: {
          primary_title: pkgTitle,
          alt_titles: pkgAltTitles,
          description: pkgDesc,
          hashtags: pkgTags.split(',').map((t) => t.trim()).filter(Boolean),
          keywords: pkgKeywords.split(',').map((k) => k.trim()).filter(Boolean),
          approve_packaging: approve,
          force_overwrite_approved: isProducer,
        },
      });
      await flash(approve ? 'Packaging approved' : 'Packaging saved');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Packaging save failed');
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
      await flash(confirm ? 'Handover confirmed' : 'Draft saved');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Handover update failed');
    }
  }

  async function verifyHandover() {
    setErr('');
    try {
      const res = await api<{ verifiedCount: number }>(`/api/episodes/${episodeId}/handover/verify`, { method: 'POST' });
      await flash(`Verified ${res.verifiedCount} file(s) with SHA-256`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Verification failed');
    }
  }

  async function submitNewVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!verDelId || !verAssetId) return setErr('Choose both a deliverable and a video file');
    setErr('');
    try {
      await api(`/api/deliverables/${verDelId}/versions`, {
        method: 'POST',
        body: { media_asset_id: verAssetId, change_notes: verNotes },
      });
      setVerNotes('');
      await flash('Version submitted for review');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Upload failed');
    }
  }

  async function triggerClipFactory() {
    setErr('');
    try {
      await api(`/api/episodes/${episodeId}/generate-clips`, { method: 'POST', body: {} });
      await flash('Clip Factory started — track progress in Clip Factory');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not start Clip Factory');
    }
  }

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'handover', label: 'Handover' },
    { id: 'media', label: `Media (${media.length})` },
    { id: 'versions', label: `Versions (${versions.length})` },
    { id: 'clips', label: `Clips (${clips.length})` },
    { id: 'packaging', label: 'Packaging' },
    { id: 'publishing', label: `Publishing (${publications.length})` },
  ];

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Clean Header */}
      <div className="hud-card p-5" style={{ borderTopColor: ep.brand_color as string, borderTopWidth: '3px' }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <button onClick={() => onNavigate({ page: 'episodes' })} className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1 mb-2 cursor-pointer">
              <ArrowLeft className="w-3.5 h-3.5" /> Episodes
            </button>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono-tc text-xs font-bold px-2 py-0.5 rounded-md" style={{ backgroundColor: `${ep.brand_color as string}22`, color: ep.brand_color as string }}>
                {ep.code as string}
              </span>
              <h1 className="font-display text-xl font-bold text-white">{ep.title as string}</h1>
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(ep.status as string)}`}>
                {prettyStatus(ep.status as string)}
              </span>
            </div>
            <div className="text-xs text-slate-400 mt-1">{ep.show_title as string} · {ep.season_title as string}</div>
          </div>

          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                onClick={triggerClipFactory}
                className="px-3.5 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-violet-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Generate Clips
              </button>
            )}
            <button
              onClick={async () => setAiBrief(await api<{ markdown: string }>(`/api/episodes/${episodeId}/ai-brief`))}
              className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5 text-sky-400" /> AI Brief
            </button>
            {isProducer && (
              <button
                onClick={archiveEpisode}
                className="p-2 rounded-xl bg-white/[0.04] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                title="Archive episode"
              >
                <Archive className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Clean 8-Step Interactive Progression Bar */}
        <div className="mt-5 pt-4 border-t border-white/[0.07]">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {progress.stages.map((st, idx) => (
              <button
                key={st.key}
                onClick={() => setTab(st.tabTarget)}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  st.state === 'completed'
                    ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-200'
                    : st.state === 'active'
                      ? 'bg-sky-500/15 border-sky-400/60 text-sky-100'
                      : st.state === 'blocked'
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                        : 'bg-[#0B111E] border-white/[0.05] text-slate-500 hover:text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono-tc opacity-80">
                  <span>0{idx + 1}</span>
                  {st.state === 'completed' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                </div>
                <div className="text-xs font-medium mt-0.5 truncate">{st.label}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {msg && <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">{err}</div>}

      {aiBrief && (
        <div className="hud-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-300">AI Editing Brief (Claude / Codex / Gemini)</span>
            <div className="flex gap-2">
              <button onClick={() => navigator.clipboard.writeText(aiBrief.markdown)} className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-200 text-xs flex items-center gap-1 cursor-pointer">
                <ClipboardCopy className="w-3 h-3" /> Copy
              </button>
              <button onClick={() => setAiBrief(null)} className="px-2.5 py-1 rounded-lg bg-white/[0.06] text-xs cursor-pointer">Close</button>
            </div>
          </div>
          <pre className="p-3 rounded-xl bg-[#080C15] border border-white/[0.06] text-[11px] font-mono-tc text-slate-300 whitespace-pre-wrap max-h-56 overflow-y-auto">
            {aiBrief.markdown}
          </pre>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/[0.07] pb-2.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
              tab === t.id ? 'bg-sky-500/20 text-sky-200' : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">Assignment & Brief</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Editor</label>
                <Select
                  disabled={!isProducer}
                  value={(ep.assigned_editor_id as string) || ''}
                  onChange={(v) => updateEpisodePatch({ assigned_editor_id: v || null })}
                  className="w-full"
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...team.filter((u) => u.roles.includes('editor') || u.roles.includes('producer')).map((u) => ({ value: u.id, label: u.name })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Status</label>
                <Select
                  value={ep.status as string}
                  onChange={(v) => updateEpisodePatch({ status: v })}
                  className="w-full"
                  options={[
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
                  ].map((s) => ({ value: s, label: prettyStatus(s) }))}
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Deadline</label>
                <input
                  type="date"
                  disabled={!isProducer}
                  value={ep.edit_deadline ? String(ep.edit_deadline).slice(0, 10) : ''}
                  onChange={(e) => updateEpisodePatch({ edit_deadline: e.target.value ? new Date(e.target.value).toISOString() : null })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 disabled:opacity-50"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Editing Notes</label>
              <textarea
                rows={4}
                defaultValue={String(ep.editing_instructions || '')}
                onBlur={(e) => {
                  if (e.target.value !== ep.editing_instructions) updateEpisodePatch({ editing_instructions: e.target.value });
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-[#0B111E] border border-white/10 text-xs focus:outline-none focus:border-sky-400/60"
              />
            </div>
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold text-white">Deliverables</h2>
            <div className="space-y-2">
              {deliverables.map((d) => (
                <div key={d.id as string} className="p-3 rounded-xl bg-[#0B111E] border border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-medium text-white">{d.title as string}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{prettyStatus(d.deliverable_type as string)} · {d.aspect_ratio as string}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(d.status as string)}`}>
                    {prettyStatus(d.status as string)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: HANDOVER */}
      {tab === 'handover' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-sky-400" /> Footage Handover
              </h2>
              {handover && (
                <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(handover.status as string)}`}>
                  {prettyStatus(handover.status as string)}
                </span>
              )}
            </div>

            <div className="p-3 rounded-xl bg-[#0B111E] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono-tc text-slate-300 truncate">{ep.nas_folder_path as string}</span>
              {canHandover && (
                <button onClick={createNasFolders} className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs flex items-center gap-1.5 cursor-pointer">
                  <FolderPlus className="w-3.5 h-3.5 text-sky-400" /> Create NAS Folders
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Camera Angles</label>
                <input type="number" min={0} value={cameraCount} onChange={(e) => setCameraCount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Audio Tracks</label>
                <input type="number" min={0} value={audioCount} onChange={(e) => setAudioCount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
              </div>
            </div>

            <textarea
              rows={2}
              value={prodNotes}
              onChange={(e) => setProdNotes(e.target.value)}
              placeholder="Camera & audio handover notes..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-white/10 text-xs"
            />

            <label className="flex items-center gap-2 text-xs text-amber-300">
              <input type="checkbox" checked={hasMissing} onChange={(e) => setHasMissing(e.target.checked)} />
              Missing footage or audio
            </label>
            {hasMissing && (
              <textarea rows={2} value={missingNotes} onChange={(e) => setMissingNotes(e.target.value)} placeholder="What is missing?" className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-rose-500/40 text-xs" />
            )}

            {canHandover && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => saveHandover(false)} className="px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs cursor-pointer">Save Draft</button>
                <button onClick={() => saveHandover(true)} className="px-3.5 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs cursor-pointer">Confirm Handover</button>
                <button onClick={verifyHandover} className="px-3.5 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer">
                  <ShieldCheck className="w-4 h-4" /> Verify Checksums
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold text-white">Upload Media</h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <Select
                value={uploadRole}
                onChange={setUploadRole}
                className="w-full"
                options={[
                  { value: 'raw_camera', label: 'Raw Footage' },
                  { value: 'audio', label: 'Audio' },
                  { value: 'graphics', label: 'Graphics' },
                  { value: 'master_export', label: 'Edit Cut / Export' },
                  { value: 'thumbnail', label: 'Thumbnail' },
                ]}
              />
              <input value={camSource} onChange={(e) => setCamSource(e.target.value)} placeholder="Source (e.g. CAM-A)" className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
            </div>
            <label className="block border border-dashed border-white/15 hover:border-sky-400/70 rounded-xl p-8 text-center cursor-pointer transition">
              <input type="file" onChange={handleFileUpload} className="hidden" disabled={uploading} />
              <Upload className="w-6 h-6 mx-auto text-sky-400 mb-2" />
              <div className="text-xs font-medium text-white">{uploading ? 'Uploading & verifying...' : 'Choose file to upload'}</div>
            </label>
          </div>
        </div>
      )}

      {/* TAB: MEDIA */}
      {tab === 'media' && (
        <div className="hud-card p-5">
          {media.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No files indexed yet.</div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-slate-400">
                  <th className="py-2.5 text-left font-medium">File</th>
                  <th className="py-2.5 text-left font-medium">Type</th>
                  <th className="py-2.5 text-left font-medium">Details</th>
                  <th className="py-2.5 text-left font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {media.map((m) => (
                  <tr key={m.id as string} className="border-b border-white/[0.05]">
                    <td className="py-3 font-medium text-white">{m.file_name as string}</td>
                    <td className="py-3 text-slate-300">{prettyStatus(m.asset_role as string)}</td>
                    <td className="py-3 font-mono-tc text-slate-400">
                      {formatBytes(m.file_size_bytes as number)}{m.width ? ` · ${m.width}×${m.height}` : ''}
                    </td>
                    <td className="py-3">
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(m.verification_status as string)}`}>
                        {prettyStatus(m.verification_status as string)}
                      </span>
                    </td>
                    <td className="py-3 text-right space-x-1.5">
                      {Boolean(m.width) && !m.proxy_asset_id && (
                        <button
                          onClick={async () => {
                            await api(`/api/media/${m.id}/proxy`, { method: 'POST' });
                            await flash('Proxy transcode queued');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 text-[11px] cursor-pointer"
                        >
                          Make Proxy
                        </button>
                      )}
                      {m.verification_status !== 'backed_up' && canHandover && (
                        <button
                          onClick={async () => {
                            await api(`/api/media/${m.id}/backup`, { method: 'PATCH' });
                            await flash('Backup verified');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] cursor-pointer"
                        >
                          Confirm Backup
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB: VERSIONS */}
      {tab === 'versions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-2.5">
            <h2 className="font-display text-base font-semibold text-white">Uploaded Cuts</h2>
            {versions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No cuts uploaded yet.</div>
            ) : (
              versions.map((v) => (
                <div key={v.id as string} className="p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.06] flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tc text-xs font-bold text-sky-400">V{v.version_number as number}</span>
                      <span className="text-xs font-medium text-white">{v.label as string}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(v.approval_status as string)}`}>
                        {prettyStatus(v.approval_status as string)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {v.open_comments as number} open comments · By {(v.uploader_name as string) || 'Worker'}
                    </div>
                  </div>
                  <button
                    onClick={() => onNavigate({ page: 'reviews', deliverableId: v.deliverable_id as string, versionId: v.id as string })}
                    className="px-3.5 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" /> Review
                  </button>
                </div>
              ))
            )}
          </div>

          {canEdit && (
            <form onSubmit={submitNewVersion} className="lg:col-span-5 hud-card p-5 space-y-3 text-xs">
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <FileVideo className="w-4 h-4 text-sky-400" /> Submit New Cut
              </h2>
              <Select
                value={verDelId}
                onChange={setVerDelId}
                className="w-full"
                options={deliverables.filter((d) => d.deliverable_type !== 'thumbnail').map((d) => ({ value: d.id as string, label: d.title as string }))}
              />
              <Select
                value={verAssetId}
                onChange={setVerAssetId}
                className="w-full"
                placeholder="Choose video file..."
                options={media.filter((m) => Boolean(m.width)).map((m) => ({ value: m.id as string, label: m.file_name as string }))}
              />
              <textarea rows={2} value={verNotes} onChange={(e) => setVerNotes(e.target.value)} placeholder="What changed in this cut?" className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-white/10" />
              <button type="submit" className="w-full py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold cursor-pointer">
                Submit for Review
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB: CLIPS */}
      {tab === 'clips' && (
        <div className="hud-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Scissors className="w-4 h-4 text-violet-400" /> Episode Clips
            </h2>
            <button onClick={() => onNavigate({ page: 'short-form' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
              Open Clip Factory →
            </button>
          </div>
          {clips.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No clips generated yet.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {clips.map((c) => (
                <div key={c.id as string} className="p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.06] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(c.status as string)}`}>{prettyStatus(c.status as string)}</span>
                    <span className="font-display font-bold text-sm text-amber-300">{c.quality_score as number}/99</span>
                  </div>
                  <div className="text-xs font-medium text-white">{c.suggested_title as string}</div>
                  <button
                    onClick={() => onNavigate({ page: 'short-form', clipId: c.id as string })}
                    className="w-full py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 text-xs font-medium cursor-pointer"
                  >
                    Open Clip Editor
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: PACKAGING & THUMBNAILS (With AI SEO Generator + Direct Thumbnail Upload!) */}
      {tab === 'packaging' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-white">Title, Description & SEO</h2>
              <button
                type="button"
                disabled={generatingSeo}
                onClick={generateAiSeo}
                className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-sky-400 hover:opacity-95 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {generatingSeo ? 'Generating SEO...' : 'AI Generate SEO'}
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Primary Title</label>
                <input
                  value={pkgTitle}
                  onChange={(e) => setPkgTitle(e.target.value)}
                  placeholder="YouTube / Release Title"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                />
              </div>

              {pkgAltTitles.length > 0 && (
                <div>
                  <label className="block text-slate-400 mb-1.5">Alternative Title Ideas (click to use)</label>
                  <div className="flex flex-wrap gap-1.5">
                    {pkgAltTitles.map((alt, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setPkgTitle(alt)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] text-left text-[11px] text-slate-200 cursor-pointer transition"
                      >
                        {alt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-slate-400 mb-1">Description</label>
                <textarea
                  rows={6}
                  value={pkgDesc}
                  onChange={(e) => setPkgDesc(e.target.value)}
                  placeholder="Episode description, chapters, links..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0B111E] border border-white/10 leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Hashtags</label>
                  <input
                    value={pkgTags}
                    onChange={(e) => setPkgTags(e.target.value)}
                    placeholder="#BangOn, #TGIQ"
                    className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">SEO Keywords</label>
                  <input
                    value={pkgKeywords}
                    onChange={(e) => setPkgKeywords(e.target.value)}
                    placeholder="football analysis, Premier League"
                    className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button onClick={() => savePackaging(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs font-medium cursor-pointer">
                Save Copy
              </button>
              {isProducer && (
                <button onClick={() => savePackaging(true)} className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] text-xs font-semibold cursor-pointer">
                  Approve Packaging
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-amber-400" /> Thumbnails
            </h2>

            <div className="flex gap-2 text-xs">
              <input
                value={thumbLabel}
                onChange={(e) => setThumbLabel(e.target.value)}
                placeholder="Label (e.g. Option A)"
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
              />
              <label className="px-3.5 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <input type="file" accept="image/*" onChange={handleThumbnailUpload} className="hidden" disabled={thumbUploading} />
                <Upload className="w-3.5 h-3.5" /> {thumbUploading ? 'Uploading...' : 'Upload'}
              </label>
            </div>

            {thumbnails.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-white/10 rounded-xl">
                Upload your thumbnail options here to compare and approve.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {thumbnails.map((th) => (
                  <div key={th.id as string} className={`p-3 rounded-xl bg-[#0B111E] border ${th.is_selected ? 'border-emerald-400/70' : 'border-white/[0.07]'}`}>
                    {Boolean(th.image_url) && (
                      <img src={th.image_url as string} alt={th.label as string} className="w-full aspect-video object-cover rounded-lg mb-2.5 bg-black" />
                    )}
                    <div className="flex items-center justify-between gap-1 text-xs mb-2">
                      <span className="font-medium text-white truncate">{th.label as string}</span>
                      <button
                        onClick={async () => {
                          await api(`/api/thumbnails/${th.id}`, { method: 'DELETE' });
                          await flash('Thumbnail removed', 'tick');
                        }}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        title="Delete thumbnail"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] ${statusColor(th.approval_status as string)}`}>
                        {prettyStatus(th.approval_status as string)}
                      </span>
                      {isProducer && th.approval_status !== 'approved' && (
                        <button
                          onClick={async () => {
                            await api(`/api/thumbnails/${th.id}/decision`, { method: 'POST', body: { decision: 'approved' } });
                            await flash(`Approved "${th.label}"`);
                          }}
                          className="px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[11px] font-medium cursor-pointer"
                        >
                          Select
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: PUBLISHING & LOG */}
      {tab === 'publishing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 hud-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">Releases</h2>
              <button onClick={() => onNavigate({ page: 'publishing' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
                Publishing Calendar →
              </button>
            </div>
            {publications.length === 0 ? (
              <div className="py-6 text-xs text-slate-500">Not scheduled yet.</div>
            ) : (
              publications.map((p) => (
                <div key={p.id as string} className="p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.06] text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-medium text-white">{p.title as string}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] ${statusColor(p.status as string)}`}>{prettyStatus(p.status as string)}</span>
                  </div>
                  <div className="text-slate-400">{p.account_name as string}</div>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-6 hud-card p-5 space-y-2.5">
            <h2 className="font-display text-base font-semibold text-white">History</h2>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {activity.map((a) => (
                <div key={a.id as string} className="text-xs pb-2 border-b border-white/[0.05]">
                  <div className="text-slate-200">{a.summary as string}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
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

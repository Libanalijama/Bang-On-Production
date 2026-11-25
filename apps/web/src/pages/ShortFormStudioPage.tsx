import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Cpu, Grid, List, Play, RefreshCw, RotateCw, Scissors, Sliders, Sparkles, Trash2, X, XCircle } from 'lucide-react';
import { Select } from '../components/Select';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser } from '../lib/types';

interface Props {
  user: AuthUser;
  initialClipId?: string;
  refreshTick: number;
}

const FACTORY_STAGES = [
  { key: 'audio', label: 'Audio Extract', jobs: ['transcribe'] },
  { key: 'asr', label: 'Transcription', jobs: ['transcribe'] },
  { key: 'hl', label: 'Highlight AI', jobs: ['detect_highlights'] },
  { key: 'ref', label: 'Reframing', jobs: ['render_clip'] },
  { key: 'cap', label: 'Captions', jobs: ['render_clip'] },
  { key: 'ren', label: 'Render', jobs: ['render_clip'] },
];

export function ShortFormStudioPage({ user, initialClipId, refreshTick }: Props) {
  const [clips, setClips] = useState<Array<Record<string, unknown>>>([]);
  const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([]);
  const [episodes, setEpisodes] = useState<Array<Record<string, unknown>>>([]);
  const [presets, setPresets] = useState<{ captionPresets: Array<Record<string, unknown>>; brandingPresets: Array<Record<string, unknown>> }>({
    captionPresets: [],
    brandingPresets: [],
  });

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [statusFilter, setStatusFilter] = useState('');
  const [episodeFilter, setEpisodeFilter] = useState('');
  const [sortBy, setSortBy] = useState('score');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [genOpen, setGenOpen] = useState(false);
  const [genForm, setGenForm] = useState({ episode_id: '', target_count: 4, framing_mode: 'split_2up', aspect_ratio: '9:16', auto_render: true });

  const [editorClip, setEditorClip] = useState<Record<string, unknown> | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editHook, setEditHook] = useState('');
  const [editStart, setEditStart] = useState(0);
  const [editEnd, setEditEnd] = useState(20);
  const [editAspect, setEditAspect] = useState('9:16');
  const [editFraming, setEditFraming] = useState('active_speaker');
  const [editCropX, setEditCropX] = useState(50);
  const [editCapPreset, setEditCapPreset] = useState('');
  const [editBrandPreset, setEditBrandPreset] = useState('');
  const [editCaptionText, setEditCaptionText] = useState('');

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const isProducer = hasRole(user, ['admin', 'producer']);
  const canEdit = hasRole(user, ['admin', 'producer', 'editor']);

  async function load() {
    const qs = new URLSearchParams({ sort: sortBy });
    if (statusFilter) qs.set('status', statusFilter);
    if (episodeFilter) qs.set('episodeId', episodeFilter);
    const [cRes, jRes, eRes, pRes] = await Promise.all([
      api<{ clips: Array<Record<string, unknown>> }>(`/api/clips?${qs.toString()}`),
      api<{ jobs: Array<Record<string, unknown>> }>('/api/jobs'),
      api<{ episodes: Array<Record<string, unknown>> }>('/api/episodes'),
      api<{ captionPresets: Array<Record<string, unknown>>; brandingPresets: Array<Record<string, unknown>> }>('/api/presets'),
    ]);
    setClips(cRes.clips);
    setJobs(jRes.jobs);
    setEpisodes(eRes.episodes);
    setPresets(pRes);
    if (!genForm.episode_id && eRes.episodes[0]) setGenForm((f) => ({ ...f, episode_id: eRes.episodes[0].id as string }));
    if (initialClipId && !editorClip) {
      const target = cRes.clips.find((c) => c.id === initialClipId);
      if (target) openClipEditor(target);
    }
  }

  useEffect(() => {
    load();
  }, [statusFilter, episodeFilter, sortBy, refreshTick]);

  function openClipEditor(c: Record<string, unknown>) {
    setEditorClip(c);
    setEditTitle(String(c.suggested_title || ''));
    setEditHook(String(c.suggested_hook || ''));
    setEditStart(Number(c.start_seconds || 0));
    setEditEnd(Number(c.end_seconds || 15));
    setEditAspect(String(c.aspect_ratio || '9:16'));
    setEditFraming(String(c.framing_mode || 'active_speaker'));
    const kf = (c.crop_keyframes as Array<Record<string, unknown>>) || [];
    setEditCropX(Number(kf[0]?.xCenterPct ?? 50));
    setEditCapPreset(String(c.caption_preset_id || ''));
    setEditBrandPreset(String(c.branding_preset_id || ''));
    const ec = (c.edited_captions as Array<{ text?: string }>) || [];
    setEditCaptionText(ec.map((x) => x.text || '').join('\n'));
  }

  async function saveClipEdits(rerender: boolean) {
    if (!editorClip) return;
    setErr('');
    try {
      const customCaps = editCaptionText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, i, arr) => {
          const span = Math.max(1, editEnd - editStart) / arr.length;
          return { start_seconds: Number((editStart + i * span).toFixed(2)), end_seconds: Number((editStart + (i + 1) * span).toFixed(2)), text: line };
        });

      await api(`/api/clips/${editorClip.id}`, {
        method: 'PATCH',
        body: {
          suggested_title: editTitle,
          suggested_hook: editHook,
          start_seconds: Number(editStart),
          end_seconds: Number(editEnd),
          aspect_ratio: editAspect,
          framing_mode: editFraming,
          crop_keyframes: editFraming === 'manual_crop' ? [{ t: 0, xCenterPct: editCropX }] : [],
          caption_preset_id: editCapPreset || null,
          branding_preset_id: editBrandPreset || null,
          edited_captions: customCaps,
        },
      });
      if (rerender) await api(`/api/clips/${editorClip.id}/render`, { method: 'POST' });
      playTone('success');
      setMsg(rerender ? 'Saved & queued re-render.' : 'Saved.');
      setEditorClip(null);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Save failed');
    }
  }

  async function launchClipFactory(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await api(`/api/episodes/${genForm.episode_id}/generate-clips`, {
        method: 'POST',
        body: { target_count: Number(genForm.target_count), framing_mode: genForm.framing_mode, aspect_ratio: genForm.aspect_ratio, auto_render: true },
      });
      playTone('success');
      setGenOpen(false);
      setMsg('Clip Factory started.');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not start Clip Factory');
    }
  }

  async function deleteClip(id: string, title: string) {
    if (!window.confirm(`Delete clip "${title}"?`)) return;
    setErr('');
    try {
      await api(`/api/clips/${id}`, { method: 'DELETE' });
      playTone('tick');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Delete failed');
    }
  }

  async function batchAction(action: 'render' | 'approve' | 'reject') {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Confirm batch ${action} for ${selectedIds.length} clip(s)?`)) return;
    const res = await api<{ succeeded: number }>('/api/clips/batch-action', {
      method: 'POST',
      body: { action, clip_ids: selectedIds, explicit_confirm: true },
    });
    playTone(action === 'approve' ? 'milestone' : 'success');
    setSelectedIds([]);
    setMsg(`Updated ${res.succeeded} clip(s).`);
    load();
  }

  function scoreShieldStyle(score: number) {
    if (score >= 85) return 'from-amber-400 to-yellow-500 text-[#070A12]';
    if (score >= 70) return 'from-sky-400 to-violet-500 text-[#070A12]';
    return 'from-slate-600 to-slate-700 text-white';
  }

  const runningJobs = jobs.filter((j) => ['queued', 'claimed', 'running'].includes(j.status as string));

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Clip Factory</h1>
          <p className="text-xs text-slate-400 mt-0.5">Automatic vertical clips, reframing, captions & approval</p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              onClick={() => setGenOpen(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-sky-400 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> Generate Clips
            </button>
          )}
          <button onClick={load} className="p-2 rounded-xl bg-[#101726] border border-white/[0.08] text-slate-300 cursor-pointer" title="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {msg && <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">{err}</div>}

      {/* Clean Pipeline Stage Bar */}
      <div className="hud-card p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-violet-400" /> Pipeline Status
          </span>
          <span className="text-slate-400">{runningJobs.length > 0 ? `${runningJobs.length} running` : 'Idle'}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {FACTORY_STAGES.map((st, idx) => {
            const activeHere = runningJobs.some((j) => st.jobs.includes(j.job_type as string) && j.status === 'running');
            const doneCount = jobs.filter((j) => st.jobs.includes(j.job_type as string) && j.status === 'completed').length;
            return (
              <div
                key={st.key}
                className={`p-2.5 rounded-xl border text-xs ${
                  activeHere
                    ? 'bg-violet-500/15 border-violet-400/50 text-violet-200'
                    : doneCount > 0
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                      : 'bg-[#0B111E] border-white/[0.06] text-slate-500'
                }`}
              >
                <div className="flex justify-between font-mono-tc text-[10px]">
                  <span>0{idx + 1}</span>
                  <span>{activeHere ? 'Live' : doneCount > 0 ? `${doneCount}✓` : '—'}</span>
                </div>
                <div className="font-medium mt-0.5">{st.label}</div>
                {activeHere && <div className="h-1 mt-1.5 rounded-full progress-active-shimmer" />}
              </div>
            );
          })}
        </div>

        {jobs.some((j) => j.status === 'failed' || j.status === 'running') && (
          <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
            {jobs
              .filter((j) => j.status === 'failed' || j.status === 'running')
              .slice(0, 4)
              .map((j) => (
                <div key={j.id as string} className="flex items-center justify-between text-xs bg-[#0B111E] px-3 py-2 rounded-lg">
                  <span className="text-slate-300 truncate">
                    {prettyStatus(j.job_type as string)} {j.error_message ? `— ${j.error_message}` : `(${j.progress_pct}%)`}
                  </span>
                  {j.status === 'failed' && (
                    <button
                      onClick={async () => {
                        await api(`/api/jobs/${j.id}/retry`, { method: 'POST' });
                        load();
                      }}
                      className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" /> Retry
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Filters with Custom Dark Dropdowns */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={episodeFilter}
            onChange={setEpisodeFilter}
            className="w-44"
            options={[{ value: '', label: 'All Episodes' }, ...episodes.map((ep) => ({ value: ep.id as string, label: ep.code as string }))]}
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            className="w-40"
            options={[
              { value: '', label: 'All Statuses' },
              ...['generating', 'suggested', 'awaiting_review', 'approved', 'scheduled', 'published', 'rejected'].map((s) => ({
                value: s,
                label: prettyStatus(s),
              })),
            ]}
          />
          <Select
            value={sortBy}
            onChange={setSortBy}
            className="w-40"
            options={[
              { value: 'score', label: 'Highest Score' },
              { value: 'newest', label: 'Newest' },
              { value: 'duration', label: 'Longest' },
            ]}
          />
        </div>

        <div className="flex items-center gap-2">
          {isProducer && selectedIds.length > 0 && (
            <>
              <button onClick={() => batchAction('render')} className="px-3 py-1.5 rounded-lg bg-violet-500/20 text-violet-200 text-xs cursor-pointer">
                Render ({selectedIds.length})
              </button>
              <button onClick={() => batchAction('approve')} className="px-3 py-1.5 rounded-lg bg-emerald-400 text-[#070A12] font-semibold text-xs cursor-pointer">
                Approve ({selectedIds.length})
              </button>
            </>
          )}
          <div className="flex bg-[#101726] p-1 rounded-lg border border-white/[0.08]">
            <button onClick={() => setViewMode('grid')} className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'grid' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400'}`}>
              <Grid className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setViewMode('list')} className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'list' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400'}`}>
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Clip Cards */}
      {clips.length === 0 ? (
        <div className="hud-card p-12 text-center text-xs text-slate-400">
          <Scissors className="w-8 h-8 mx-auto mb-2 text-slate-600" />
          No clips yet. Click <strong>Generate Clips</strong> to turn an episode into 9:16 shorts.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {clips.map((c) => {
            const score = Number(c.quality_score || 0);
            const checked = selectedIds.includes(c.id as string);
            return (
              <div key={c.id as string} className="hud-card hud-card-interactive overflow-hidden flex flex-col justify-between">
                <div className="relative aspect-[9/12] bg-[#070A12] flex items-center justify-center overflow-hidden">
                  {c.rendered_media_asset_id ? (
                    <video controls preload="metadata" src={`/api/media/${c.rendered_media_asset_id}/stream`} className="w-full h-full object-cover" />
                  ) : (
                    <div className="text-center p-4 text-xs text-slate-500">
                      <Play className="w-7 h-7 mx-auto mb-1 opacity-40" />
                      {c.status === 'generating' ? 'Rendering...' : 'Pending render'}
                    </div>
                  )}

                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() =>
                      setSelectedIds((prev) => (checked ? prev.filter((id) => id !== c.id) : [...prev, c.id as string]))
                    }
                    className={`absolute top-3 left-3 w-5 h-5 rounded-md border flex items-center justify-center transition cursor-pointer ${
                      checked
                        ? 'bg-sky-400 border-sky-300 text-[#070A12]'
                        : 'bg-[#080C15]/80 border-white/25 hover:border-sky-400/70 text-transparent'
                    }`}
                    title={checked ? 'Deselect clip' : 'Select clip'}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </button>

                  <div className={`absolute top-2.5 right-2.5 w-10 h-11 rating-shield bg-gradient-to-b ${scoreShieldStyle(score)} flex flex-col items-center justify-center`}>
                    <span className="font-display font-bold text-sm leading-none">{score}</span>
                    <span className="text-[8px] font-bold">EST</span>
                  </div>

                  <div className="absolute bottom-2 left-2 right-2 flex justify-between pointer-events-none">
                    <span className="px-2 py-0.5 rounded-md bg-black/75 font-mono-tc text-[10px] text-white">
                      {Number(c.duration_seconds || 0).toFixed(0)}s · {c.aspect_ratio as string}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-black/75 text-[10px] text-violet-200">
                      {prettyStatus(c.framing_mode as string)}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tc text-[11px]" style={{ color: c.brand_color as string }}>{c.episode_code as string}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] ${statusColor(c.status as string)}`}>{prettyStatus(c.status as string)}</span>
                  </div>
                  <div className="font-medium text-sm text-white line-clamp-2">{c.suggested_title as string}</div>

                  <div className="flex items-center gap-1.5 pt-2 border-t border-white/[0.06]">
                    <button onClick={() => openClipEditor(c)} className="flex-1 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-white flex items-center justify-center gap-1 cursor-pointer">
                      <Sliders className="w-3 h-3" /> Edit
                    </button>
                    {isProducer && c.status !== 'approved' && Boolean(c.rendered_version_id) && (
                      <button
                        onClick={async () => {
                          await api(`/api/clips/${c.id}/decision`, { method: 'POST', body: { decision: 'approved' } });
                          playTone('milestone');
                          load();
                        }}
                        className="p-1.5 rounded-lg bg-emerald-400 text-[#070A12] cursor-pointer"
                        title="Approve"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                    )}
                    {isProducer && (
                      <button
                        onClick={() => deleteClip(c.id as string, c.suggested_title as string)}
                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                        title="Delete clip"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="hud-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] text-slate-400">
                <th className="p-3.5 text-left font-medium">Clip</th>
                <th className="p-3.5 text-left font-medium">Episode</th>
                <th className="p-3.5 text-left font-medium">Score</th>
                <th className="p-3.5 text-left font-medium">Status</th>
                <th className="p-3.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {clips.map((c) => (
                <tr key={c.id as string} className="border-b border-white/[0.05]">
                  <td className="p-3.5 font-medium text-white">{c.suggested_title as string}</td>
                  <td className="p-3.5 font-mono-tc" style={{ color: c.brand_color as string }}>{c.episode_code as string}</td>
                  <td className="p-3.5 font-display font-bold text-amber-300">{c.quality_score as number}/99</td>
                  <td className="p-3.5"><span className={`px-2 py-0.5 rounded-md border text-[10px] ${statusColor(c.status as string)}`}>{prettyStatus(c.status as string)}</span></td>
                  <td className="p-3.5 text-right space-x-1.5">
                    <button onClick={() => openClipEditor(c)} className="px-2.5 py-1 rounded-lg bg-white/[0.06] text-xs cursor-pointer">Edit</button>
                    {isProducer && (
                      <button onClick={() => deleteClip(c.id as string, c.suggested_title as string)} className="p-1 rounded text-slate-400 hover:text-rose-400 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Generate Clips Modal */}
      {genOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={launchClipFactory} className="w-full max-w-md rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Generate Clips</h2>
              <button type="button" onClick={() => setGenOpen(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">Episode</label>
                <Select
                  value={genForm.episode_id}
                  onChange={(v) => setGenForm({ ...genForm, episode_id: v })}
                  className="w-full"
                  options={episodes.map((ep) => ({ value: ep.id as string, label: `${ep.code} — ${ep.title}` }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Framing Style</label>
                  <Select
                    value={genForm.framing_mode}
                    onChange={(v) => setGenForm({ ...genForm, framing_mode: v })}
                    className="w-full"
                    options={[
                      { value: 'active_speaker', label: 'Active Speaker' },
                      { value: 'split_2up', label: '2-Presenter Split' },
                      { value: 'panel_safe', label: '7-Person Panel Safe' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Number of Clips</label>
                  <input type="number" min={1} max={15} value={genForm.target_count} onChange={(e) => setGenForm({ ...genForm, target_count: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGenOpen(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-violet-400 text-[#070A12] font-semibold cursor-pointer">Start</button>
            </div>
          </form>
        </div>
      )}

      {/* Clip Editor Modal */}
      {editorClip && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0F172A] border border-white/12 p-6 dropdown-pop">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/[0.07]">
              <h3 className="font-display text-lg font-bold text-white">{editTitle}</h3>
              <button onClick={() => setEditorClip(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-5 flex flex-col items-center">
                <div className="relative w-full max-w-[260px] aspect-[9/16] rounded-xl overflow-hidden bg-black border border-white/10">
                  {editorClip.rendered_media_asset_id ? (
                    <video controls src={`/api/media/${editorClip.rendered_media_asset_id}/stream`} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-500 p-4 text-center">Save & Re-Render to preview</div>
                  )}
                  <div className="pointer-events-none absolute inset-x-3 top-[12%] bottom-[22%] border border-dashed border-sky-400/35 rounded" />
                </div>
              </div>

              <div className="md:col-span-7 space-y-3 text-xs">
                <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Clip title" className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Start (sec)</label>
                    <input type="number" step="0.1" min={0} value={editStart} onChange={(e) => setEditStart(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 font-mono-tc" />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">End (sec)</label>
                    <input type="number" step="0.1" min={1} value={editEnd} onChange={(e) => setEditEnd(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 font-mono-tc" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Aspect Ratio</label>
                    <Select
                      value={editAspect}
                      onChange={setEditAspect}
                      className="w-full"
                      options={[
                        { value: '9:16', label: '9:16 Vertical' },
                        { value: '1:1', label: '1:1 Square' },
                        { value: '16:9', label: '16:9 Landscape' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Framing</label>
                    <Select
                      value={editFraming}
                      onChange={setEditFraming}
                      className="w-full"
                      options={[
                        { value: 'active_speaker', label: 'Active Speaker' },
                        { value: 'split_2up', label: '2-Presenter Split' },
                        { value: 'panel_safe', label: '7-Person Panel Safe' },
                        { value: 'manual_crop', label: 'Manual Crop' },
                      ]}
                    />
                  </div>
                </div>

                {editFraming === 'manual_crop' && (
                  <div>
                    <label className="block text-slate-400 mb-1">Horizontal Position: {editCropX}%</label>
                    <input type="range" min={15} max={85} value={editCropX} onChange={(e) => setEditCropX(Number(e.target.value))} className="w-full accent-violet-400" />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <Select
                    value={editCapPreset}
                    onChange={setEditCapPreset}
                    className="w-full"
                    options={[{ value: '', label: 'Default Captions' }, ...presets.captionPresets.map((p) => ({ value: p.id as string, label: p.name as string }))]}
                  />
                  <Select
                    value={editBrandPreset}
                    onChange={setEditBrandPreset}
                    className="w-full"
                    options={[{ value: '', label: 'Default Logo' }, ...presets.brandingPresets.map((p) => ({ value: p.id as string, label: p.name as string }))]}
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Captions (one line per cue)</label>
                  <textarea rows={4} value={editCaptionText} onChange={(e) => setEditCaptionText(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-white/10 font-mono-tc" />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button onClick={() => saveClipEdits(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] cursor-pointer">Save</button>
                  <button onClick={() => saveClipEdits(true)} className="px-4 py-2 rounded-lg bg-violet-400 text-[#070A12] font-semibold cursor-pointer">Save & Re-Render</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Grid,
  List,
  Play,
  RefreshCw,
  RotateCw,
  Scissors,
  Sliders,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser } from '../lib/types';

interface Props {
  user: AuthUser;
  initialClipId?: string;
  refreshTick: number;
}

const FACTORY_STAGES = [
  { key: 'extracting_audio', label: 'Audio Extract', jobs: ['transcribe'] },
  { key: 'transcribing_speech', label: 'Transcription', jobs: ['transcribe'] },
  { key: 'analyzing_audio_energy', label: 'Highlight AI', jobs: ['detect_highlights'] },
  { key: 'calculating_reframe_path', label: 'Reframing', jobs: ['render_clip'] },
  { key: 'generating_ass_captions', label: 'Captions & Logo', jobs: ['render_clip'] },
  { key: 'rendering_video', label: 'Video Render', jobs: ['render_clip'] },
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

  // Generate Clips Modal
  const [genOpen, setGenOpen] = useState(false);
  const [genForm, setGenForm] = useState({
    episode_id: '',
    target_count: 4,
    framing_mode: 'split_2up',
    aspect_ratio: '9:16',
    auto_render: true,
  });

  // Dedicated Clip Editor State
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
    if (!genForm.episode_id && eRes.episodes[0]) {
      setGenForm((f) => ({ ...f, episode_id: eRes.episodes[0].id as string }));
    }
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
          return {
            start_seconds: Number((editStart + i * span).toFixed(2)),
            end_seconds: Number((editStart + (i + 1) * span).toFixed(2)),
            text: line,
          };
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
      if (rerender) {
        await api(`/api/clips/${editorClip.id}/render`, { method: 'POST' });
        setMsg('Clip edits saved & queued for FFmpeg re-render!');
      } else {
        setMsg('Clip edits saved.');
      }
      playTone('success');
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
        body: {
          target_count: Number(genForm.target_count),
          framing_mode: genForm.framing_mode,
          aspect_ratio: genForm.aspect_ratio,
          auto_render: genForm.auto_render,
        },
      });
      playTone('success');
      setGenOpen(false);
      setMsg('Clip Factory pipeline started! Live stage telemetry updates automatically.');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not launch Clip Factory');
    }
  }

  async function batchAction(action: 'render' | 'approve' | 'reject') {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Confirm batch ${action.toUpperCase()} for ${selectedIds.length} clip(s)?`)) return;
    const res = await api<{ succeeded: number; skipped: Array<{ id: string; reason: string }> }>('/api/clips/batch-action', {
      method: 'POST',
      body: { action, clip_ids: selectedIds, explicit_confirm: true },
    });
    playTone(action === 'approve' ? 'milestone' : 'success');
    setSelectedIds([]);
    setMsg(`Batch ${action}: ${res.succeeded} succeeded${res.skipped.length ? `, ${res.skipped.length} skipped` : ''}.`);
    load();
  }

  function scoreShieldStyle(score: number) {
    if (score >= 85) return 'from-amber-400 to-yellow-500 text-[#070A12]';
    if (score >= 70) return 'from-sky-400 to-violet-500 text-[#070A12]';
    return 'from-slate-600 to-slate-700 text-white';
  }

  const runningJobs = jobs.filter((j) => ['queued', 'claimed', 'running'].includes(j.status as string));

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto">
      {/* Clip Factory Command Header */}
      <div className="hud-card p-4 border-t-2 border-t-violet-500 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-display uppercase tracking-[0.2em] text-violet-400 font-bold flex items-center gap-1.5">
            <Scissors className="w-3.5 h-3.5" /> Bang On Clip Factory · Short-Form Studio
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Automatic Clipping & Short-Form Approval</h1>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              onClick={() => setGenOpen((o) => !o)}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-violet-500 to-sky-400 text-[#070A12] font-display font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> Generate Clips
            </button>
          )}
          <button onClick={load} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs flex items-center gap-1 cursor-pointer">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300">{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">{err}</div>}

      {/* Visual AI Processing Pipeline Stage Bar (Connected to Real processing_jobs!) */}
      <div className="hud-card p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="font-display text-xs uppercase tracking-wider font-bold text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-violet-400" /> Clip Factory Pipeline Telemetry ({runningJobs.length} active · {jobs.length} total)
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mb-3">
          {FACTORY_STAGES.map((st, idx) => {
            const activeHere = runningJobs.some((j) => st.jobs.includes(j.job_type as string) && j.status === 'running');
            const doneCount = jobs.filter((j) => st.jobs.includes(j.job_type as string) && j.status === 'completed').length;
            return (
              <div
                key={st.key}
                className={`p-2.5 rounded-lg border text-xs ${
                  activeHere
                    ? 'bg-violet-500/15 border-violet-400 text-violet-200'
                    : doneCount > 0
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                      : 'bg-[#080D18] border-slate-800 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between font-mono-tc text-[10px]">
                  <span>STAGE 0{idx + 1}</span>
                  <span>{activeHere ? 'LIVE' : doneCount > 0 ? `${doneCount}✓` : 'IDLE'}</span>
                </div>
                <div className="font-display font-bold mt-0.5">{st.label}</div>
                {activeHere && <div className="h-1 mt-1.5 rounded-full progress-active-shimmer" />}
              </div>
            );
          })}
        </div>

        {/* Recent Worker Jobs Queue with Retry/Cancel */}
        {jobs.length > 0 && (
          <div className="space-y-1.5 max-h-36 overflow-y-auto pt-2 border-t border-slate-800/80">
            {jobs.slice(0, 8).map((j) => (
              <div key={j.id as string} className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#070A12] px-2.5 py-1.5 rounded border border-slate-800/80">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusColor(j.status as string)}`}>
                    {j.status as string}
                  </span>
                  <span className="font-mono-tc text-slate-300">{prettyStatus(j.job_type as string)}</span>
                  <span className="text-slate-400 truncate">{(j.clip_title as string) || (j.episode_code as string) || ''}</span>
                  {Boolean(j.error_message) && <span className="text-rose-400 truncate max-w-md">— {String(j.error_message)}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-tc text-sky-300">{j.progress_pct as number}% · {String(j.progress_stage || '')}</span>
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
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Generate Clips Form */}
      {genOpen && (
        <form onSubmit={launchClipFactory} className="hud-card p-4 border-t-2 border-t-violet-400 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
          <select value={genForm.episode_id} onChange={(e) => setGenForm({ ...genForm, episode_id: e.target.value })} className="md:col-span-2 px-3 py-2 rounded bg-[#070A12] border border-slate-700">
            {episodes.map((ep) => (
              <option key={ep.id as string} value={ep.id as string}>{ep.code as string} — {ep.title as string}</option>
            ))}
          </select>
          <select value={genForm.framing_mode} onChange={(e) => setGenForm({ ...genForm, framing_mode: e.target.value })} className="px-3 py-2 rounded bg-[#070A12] border border-slate-700">
            <option value="active_speaker">Active Speaker (1-Person Track)</option>
            <option value="split_2up">2-Presenter Split (TGIQ / Court)</option>
            <option value="panel_safe">7-Person Panel Safe (CMIIW)</option>
          </select>
          <input
            type="number"
            min={1}
            max={15}
            value={genForm.target_count}
            onChange={(e) => setGenForm({ ...genForm, target_count: Number(e.target.value) })}
            className="px-3 py-2 rounded bg-[#070A12] border border-slate-700"
            placeholder="# Clips"
          />
          <button type="submit" className="px-4 py-2 rounded bg-violet-400 hover:bg-violet-300 text-[#070A12] font-display font-bold uppercase cursor-pointer">
            Launch Pipeline
          </button>
        </form>
      )}

      {/* Filter & Batch Control Bar */}
      <div className="hud-card p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select value={episodeFilter} onChange={(e) => setEpisodeFilter(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700">
            <option value="">All Episodes</option>
            {episodes.map((ep) => (
              <option key={ep.id as string} value={ep.id as string}>{ep.code as string}</option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700">
            <option value="">All Statuses</option>
            {['generating', 'suggested', 'awaiting_editing', 'editing', 'awaiting_review', 'revisions_required', 'approved', 'scheduled', 'published', 'rejected', 'failed'].map((s) => (
              <option key={s} value={s}>{prettyStatus(s)}</option>
            ))}
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700">
            <option value="score">Sort: Est. Quality Score</option>
            <option value="newest">Sort: Newest</option>
            <option value="duration">Sort: Duration</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {isProducer && selectedIds.length > 0 && (
            <>
              <button onClick={() => batchAction('render')} className="px-2.5 py-1.5 rounded bg-violet-500/20 text-violet-200 border border-violet-500/40 cursor-pointer">
                Batch Render ({selectedIds.length})
              </button>
              <button onClick={() => batchAction('approve')} className="px-2.5 py-1.5 rounded bg-emerald-400 text-[#070A12] font-bold cursor-pointer">
                Batch Approve ({selectedIds.length})
              </button>
            </>
          )}
          <button onClick={() => setViewMode('grid')} className={`p-1.5 rounded cursor-pointer ${viewMode === 'grid' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400'}`}>
            <Grid className="w-4 h-4" />
          </button>
          <button onClick={() => setViewMode('list')} className={`p-1.5 rounded cursor-pointer ${viewMode === 'list' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400'}`}>
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* EA Sports FC × Valorant Inspired Clip Cards Grid */}
      {clips.length === 0 ? (
        <div className="hud-card p-12 text-center text-xs text-slate-400">
          <Scissors className="w-9 h-9 mx-auto mb-2 text-slate-600" />
          No clips in Clip Factory yet. Hand over an episode video and click <strong>Generate Clips</strong> to run the automated clipping pipeline.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {clips.map((c) => {
            const score = Number(c.quality_score || 0);
            const checked = selectedIds.includes(c.id as string);
            return (
              <div
                key={c.id as string}
                className="hud-card hud-card-interactive overflow-hidden flex flex-col justify-between relative"
                style={{ borderTopColor: c.brand_color as string, borderTopWidth: '3px' }}
              >
                {/* Video Preview Window */}
                <div className="relative aspect-[9/12] bg-[#070A12] flex items-center justify-center overflow-hidden">
                  {c.rendered_media_asset_id ? (
                    <video
                      controls
                      preload="metadata"
                      src={`/api/media/${c.rendered_media_asset_id}/stream`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-4 text-xs text-slate-500">
                      <Play className="w-8 h-8 mx-auto mb-1 opacity-40" />
                      {c.status === 'generating' ? 'Rendering via FFmpeg...' : 'Not rendered yet'}
                    </div>
                  )}

                  {/* Select Checkbox */}
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedIds((prev) =>
                        e.target.checked ? [...prev, c.id as string] : prev.filter((id) => id !== c.id)
                      )
                    }
                    className="absolute top-2.5 left-2.5 w-4 h-4 accent-sky-400 cursor-pointer"
                  />

                  {/* EA FC Quality Score Shield */}
                  <div
                    title="Internal estimated highlight quality heuristic (not a guarantee of views)"
                    className={`absolute top-2 right-2 w-11 h-12 rating-shield bg-gradient-to-b ${scoreShieldStyle(score)} flex flex-col items-center justify-center shadow-lg`}
                  >
                    <span className="font-display font-extrabold text-base leading-none">{score}</span>
                    <span className="text-[8px] font-display uppercase font-bold tracking-wider">EST</span>
                  </div>

                  {/* Duration & Framing Pill */}
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                    <span className="px-1.5 py-0.5 rounded bg-black/75 font-mono-tc text-[10px] text-white">
                      {Number(c.duration_seconds || 0).toFixed(1)}s · {c.aspect_ratio as string}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-black/75 font-mono-tc text-[10px] text-violet-300">
                      {prettyStatus(c.framing_mode as string)}
                    </span>
                  </div>
                </div>

                {/* Card Details */}
                <div className="p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tc text-[10px] font-bold" style={{ color: c.brand_color as string }}>
                      {c.episode_code as string}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusColor(c.status as string)}`}>
                      {prettyStatus(c.status as string)}
                    </span>
                  </div>
                  <div className="font-display font-bold text-sm text-white line-clamp-2">{c.suggested_title as string}</div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{c.rationale as string}</p>

                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-800/80">
                    <button
                      onClick={() => openClipEditor(c)}
                      className="flex-1 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sliders className="w-3 h-3" /> Edit Clip
                    </button>
                    {isProducer && c.status !== 'approved' && Boolean(c.rendered_version_id) && (
                      <button
                        onClick={async () => {
                          await api(`/api/clips/${c.id}/decision`, { method: 'POST', body: { decision: 'approved' } });
                          playTone('milestone');
                          setMsg(`Approved "${c.suggested_title}" for publishing!`);
                          load();
                        }}
                        className="px-2.5 py-1.5 rounded bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-bold text-xs cursor-pointer"
                        title="Approve Clip"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isProducer && c.status !== 'rejected' && (
                      <button
                        onClick={async () => {
                          await api(`/api/clips/${c.id}/decision`, { method: 'POST', body: { decision: 'rejected' } });
                          playTone('tick');
                          load();
                        }}
                        className="px-2 py-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs cursor-pointer"
                        title="Reject Clip"
                      >
                        <XCircle className="w-3.5 h-3.5" />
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
              <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                <th className="p-3 text-left">Clip</th>
                <th className="p-3 text-left">Episode</th>
                <th className="p-3 text-left">Score</th>
                <th className="p-3 text-left">Timing / Framing</th>
                <th className="p-3 text-left">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {clips.map((c) => (
                <tr key={c.id as string} className="border-b border-slate-800/60">
                  <td className="p-3 font-semibold text-white">{c.suggested_title as string}</td>
                  <td className="p-3 font-mono-tc" style={{ color: c.brand_color as string }}>{c.episode_code as string}</td>
                  <td className="p-3 font-display font-bold text-amber-300">{c.quality_score as number}/99</td>
                  <td className="p-3 font-mono-tc text-slate-400">{Number(c.duration_seconds).toFixed(1)}s · {c.aspect_ratio as string} · {c.framing_mode as string}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded border text-[10px] ${statusColor(c.status as string)}`}>{prettyStatus(c.status as string)}</span>
                  </td>
                  <td className="p-3 text-right">
                    <button onClick={() => openClipEditor(c)} className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer">
                      Clip Editor
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* DEDICATED CLIP EDITOR MODAL */}
      {editorClip && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="hud-card w-full max-w-4xl max-h-[90vh] overflow-y-auto p-5 border-t-2 border-t-violet-400">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
              <div>
                <div className="text-[10px] font-display uppercase tracking-widest text-violet-400">Clip Factory Editor</div>
                <h3 className="font-display text-lg font-bold text-white">{editTitle}</h3>
              </div>
              <button onClick={() => setEditorClip(null)} className="p-1.5 rounded bg-slate-800 text-slate-300 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Preview with Safe-Zone Overlay */}
              <div className="md:col-span-5 flex flex-col items-center">
                <div className="relative w-full max-w-[270px] aspect-[9/16] rounded-xl overflow-hidden bg-black border border-slate-700">
                  {editorClip.rendered_media_asset_id ? (
                    <video controls src={`/api/media/${editorClip.rendered_media_asset_id}/stream`} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-500 p-4 text-center">
                      Click "Save & Re-Render" to generate updated {editAspect} MP4 preview
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-x-3 top-[12%] bottom-[22%] border border-dashed border-sky-400/35 rounded" title="Platform Safe Zone" />
                </div>
                <div className="text-[10px] font-mono-tc text-slate-400 mt-2">
                  Dashed frame = TikTok / Reels / Shorts Safe Zone
                </div>
              </div>

              {/* Controls */}
              <div className="md:col-span-7 space-y-3 text-xs">
                <label className="block">
                  <span className="text-[10px] uppercase text-slate-400">Clip Title</span>
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
                </label>
                <label className="block">
                  <span className="text-[10px] uppercase text-slate-400">Opening Hook</span>
                  <input value={editHook} onChange={(e) => setEditHook(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700" />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="text-[10px] uppercase text-slate-400">Start (seconds)</span>
                    <input type="number" step="0.1" min={0} value={editStart} onChange={(e) => setEditStart(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 font-mono-tc" />
                  </label>
                  <label>
                    <span className="text-[10px] uppercase text-slate-400">End (seconds)</span>
                    <input type="number" step="0.1" min={1} value={editEnd} onChange={(e) => setEditEnd(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 font-mono-tc" />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="text-[10px] uppercase text-slate-400">Aspect Ratio</span>
                    <select value={editAspect} onChange={(e) => setEditAspect(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700">
                      <option value="9:16">9:16 Vertical (Shorts/TikTok/Reels)</option>
                      <option value="1:1">1:1 Square</option>
                      <option value="16:9">16:9 Horizontal</option>
                    </select>
                  </label>
                  <label>
                    <span className="text-[10px] uppercase text-slate-400">Reframing Strategy</span>
                    <select value={editFraming} onChange={(e) => setEditFraming(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700">
                      <option value="active_speaker">Active Speaker Tracking</option>
                      <option value="split_2up">2-Presenter Split Screen</option>
                      <option value="panel_safe">7-Person Panel Safe Layout</option>
                      <option value="manual_crop">Manual Crop Position</option>
                    </select>
                  </label>
                </div>

                {editFraming === 'manual_crop' && (
                  <label className="block">
                    <span className="text-[10px] uppercase text-slate-400">Manual Crop Horizontal Center: {editCropX}%</span>
                    <input type="range" min={15} max={85} value={editCropX} onChange={(e) => setEditCropX(Number(e.target.value))} className="w-full accent-violet-400" />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="text-[10px] uppercase text-slate-400">Caption Preset</span>
                    <select value={editCapPreset} onChange={(e) => setEditCapPreset(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700">
                      <option value="">Default Bang On Karaoke</option>
                      {presets.captionPresets.map((p) => (
                        <option key={p.id as string} value={p.id as string}>{p.name as string}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="text-[10px] uppercase text-slate-400">Branding / Logo Preset</span>
                    <select value={editBrandPreset} onChange={(e) => setEditBrandPreset(e.target.value)} className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700">
                      <option value="">Default Bang On Logo</option>
                      {presets.brandingPresets.map((p) => (
                        <option key={p.id as string} value={p.id as string}>{p.name as string}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="text-[10px] uppercase text-slate-400">Custom / Corrected Captions (one line per cue)</span>
                  <textarea
                    rows={4}
                    value={editCaptionText}
                    onChange={(e) => setEditCaptionText(e.target.value)}
                    placeholder="Leave blank to use automatic transcript captions, or type custom caption lines here..."
                    className="mt-1 w-full px-3 py-2 rounded bg-[#070A12] border border-slate-700 font-mono-tc"
                  />
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button onClick={() => saveClipEdits(false)} className="px-3.5 py-2 rounded bg-slate-800 hover:bg-slate-700 font-semibold cursor-pointer">
                    Save Only
                  </button>
                  <button onClick={() => saveClipEdits(true)} className="px-4 py-2 rounded bg-violet-400 hover:bg-violet-300 text-[#070A12] font-display font-bold uppercase cursor-pointer">
                    Save & Re-Render Version
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

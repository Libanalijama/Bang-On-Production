import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Cpu, Grid, List, Play, RefreshCw, RotateCw, Scissors, Sliders, Sparkles, Trash2, X } from 'lucide-react';
import { ClipTimelineEditor } from '../components/ClipTimelineEditor';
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
  { key: 'asr', label: 'Whisper Speech AI', jobs: ['transcribe'] },
  { key: 'hl', label: 'Hook Psychology', jobs: ['detect_highlights'] },
  { key: 'ref', label: 'Face Reframing', jobs: ['render_clip'] },
  { key: 'cap', label: 'Synced Captions', jobs: ['render_clip'] },
  { key: 'ren', label: 'Final Render', jobs: ['render_clip'] },
];

export function ShortFormStudioPage({ user, initialClipId, refreshTick }: Props) {
  const [clips, setClips] = useState<Array<Record<string, unknown>>>([]);
  const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([]);
  const [episodes, setEpisodes] = useState<Array<Record<string, unknown>>>([]);

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [statusFilter, setStatusFilter] = useState('');
  const [episodeFilter, setEpisodeFilter] = useState('');
  const [sortBy, setSortBy] = useState('score');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [genOpen, setGenOpen] = useState(false);
  const [genForm, setGenForm] = useState({
    episode_id: '',
    quality_bar: 'balanced' as 'strict' | 'balanced' | 'generous',
    framing_mode: 'auto',
    enable_hook_first: true,
    aspect_ratio: '9:16',
  });

  const [activeEditorClipId, setActiveEditorClipId] = useState<string | null>(initialClipId || null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const clipsContainerRef = useRef<HTMLDivElement | null>(null);

  function pauseAllCardVideos() {
    clipsContainerRef.current?.querySelectorAll('video').forEach((v) => {
      try {
        v.pause();
      } catch {
        // ignore
      }
    });
  }

  function openTimelineEditor(clipId: string) {
    pauseAllCardVideos();
    setActiveEditorClipId(clipId);
  }

  const isProducer = hasRole(user, ['admin', 'producer']);
  const canEdit = hasRole(user, ['admin', 'producer', 'editor']);

  async function load() {
    const qs = new URLSearchParams({ sort: sortBy });
    if (statusFilter) qs.set('status', statusFilter);
    if (episodeFilter) qs.set('episodeId', episodeFilter);
    const [cRes, jRes, eRes] = await Promise.all([
      api<{ clips: Array<Record<string, unknown>> }>(`/api/clips?${qs.toString()}`),
      api<{ jobs: Array<Record<string, unknown>> }>('/api/jobs'),
      api<{ episodes: Array<Record<string, unknown>> }>('/api/episodes'),
    ]);
    setClips(cRes.clips);
    setJobs(jRes.jobs);
    setEpisodes(eRes.episodes);
    if (!genForm.episode_id && eRes.episodes[0]) setGenForm((f) => ({ ...f, episode_id: eRes.episodes[0].id as string }));
  }

  useEffect(() => {
    load();
  }, [statusFilter, episodeFilter, sortBy, refreshTick]);

  useEffect(() => {
    if (initialClipId) {
      pauseAllCardVideos();
      setActiveEditorClipId(initialClipId);
    }
  }, [initialClipId]);

  useEffect(() => {
    if (activeEditorClipId) pauseAllCardVideos();
  }, [activeEditorClipId]);

  async function launchClipFactory(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await api(`/api/episodes/${genForm.episode_id}/generate-clips`, {
        method: 'POST',
        body: {
          quality_bar: genForm.quality_bar,
          framing_mode: genForm.framing_mode,
          enable_hook_first: genForm.enable_hook_first,
          aspect_ratio: genForm.aspect_ratio,
          auto_render: true,
        },
      });
      playTone('success');
      setGenOpen(false);
      setMsg('Clip Factory started — transcribing speech, scoring hooks, and tracking faces automatically.');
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

  async function batchAction(action: 'render' | 'approve' | 'reject' | 'delete') {
    if (selectedIds.length === 0) return;
    const label = action === 'delete' ? `permanently delete ${selectedIds.length} clip(s)` : `batch ${action} ${selectedIds.length} clip(s)`;
    if (!window.confirm(`Confirm: ${label}?`)) return;
    setErr('');
    try {
      const res = await api<{ succeeded: number; skipped?: Array<{ id: string; reason: string }> }>('/api/clips/batch-action', {
        method: 'POST',
        body: { action, clip_ids: selectedIds, explicit_confirm: true },
      });
      playTone(action === 'approve' ? 'milestone' : action === 'delete' ? 'tick' : 'success');
      setSelectedIds([]);
      const skippedNote = res.skipped && res.skipped.length > 0 ? ` (${res.skipped.length} skipped)` : '';
      setMsg(
        action === 'delete'
          ? `Deleted ${res.succeeded} clip(s)${skippedNote}.`
          : `Updated ${res.succeeded} clip(s)${skippedNote}.`
      );
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Batch action failed');
    }
  }

  function scoreShieldStyle(score: number) {
    if (score >= 82) return 'from-amber-400 to-yellow-500 text-[#070A12]';
    if (score >= 68) return 'from-sky-400 to-violet-500 text-[#070A12]';
    return 'from-slate-600 to-slate-700 text-white';
  }

  const runningJobs = jobs.filter((j) => ['queued', 'claimed', 'running'].includes(j.status as string));

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Clip Factory</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            AI speech transcription, hook-first viral clipping, face-tracked 9:16 reframing & full timeline editing
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              onClick={() => setGenOpen(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-sky-400 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> Find Viral Clips
            </button>
          )}
          <button onClick={load} className="p-2 rounded-xl bg-[#101726] border border-white/[0.08] text-slate-300 cursor-pointer" title="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Clean Pipeline Stage Bar */}
      <div className="hud-card p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-violet-400" /> AI Pipeline Status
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

      {/* Filters */}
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

        <div className="flex flex-wrap items-center gap-2">
          {isProducer && clips.length > 0 && (
            <button
              onClick={() =>
                setSelectedIds((prev) =>
                  prev.length === clips.length ? [] : clips.map((c) => c.id as string)
                )
              }
              className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-slate-300 text-xs cursor-pointer"
            >
              {selectedIds.length === clips.length ? 'Clear Selection' : 'Select All'}
            </button>
          )}
          {isProducer && selectedIds.length > 0 && (
            <>
              <button onClick={() => batchAction('render')} className="px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 text-xs cursor-pointer">
                Render ({selectedIds.length})
              </button>
              <button onClick={() => batchAction('approve')} className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs cursor-pointer">
                Approve ({selectedIds.length})
              </button>
              <button
                onClick={() => batchAction('delete')}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200 font-medium text-xs flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedIds.length})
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

      {/* Clip Cards (ref lets us auto-pause any playing card video before opening the Timeline Editor!) */}
      <div ref={clipsContainerRef}>
      {clips.length === 0 ? (
        <div className="hud-card p-12 text-center text-xs text-slate-400">
          <Scissors className="w-8 h-8 mx-auto mb-2 text-slate-600" />
          No clips yet. Click <strong>Find Viral Clips</strong> to transcribe an episode and extract only its strongest moments.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {clips.map((c) => {
            const score = Number(c.quality_score || 0);
            const checked = selectedIds.includes(c.id as string);
            const sb = (c.scoring_breakdown as Record<string, unknown>) || {};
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

                  <div className="absolute top-3 left-10 flex items-center gap-1">
                    {Boolean(sb.hookFirst) && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#070A12] font-bold text-[9px] uppercase tracking-wide shadow">
                        Hook First
                      </span>
                    )}
                    {Number(sb.beatCount || 1) >= 2 && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-400 text-[#070A12] font-bold text-[9px] uppercase tracking-wide shadow">
                        {Number(sb.beatCount)} Cuts
                      </span>
                    )}
                  </div>

                  <div className={`absolute top-2.5 right-2.5 w-10 h-11 rating-shield bg-gradient-to-b ${scoreShieldStyle(score)} flex flex-col items-center justify-center`}>
                    <span className="font-display font-bold text-sm leading-none">{score}</span>
                    <span className="text-[8px] font-bold">VIRAL</span>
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
                  {Boolean(c.rationale) && (
                    <div className="text-[11px] text-slate-400 line-clamp-2">{String(c.rationale)}</div>
                  )}

                  <div className="flex items-center gap-1.5 pt-2 border-t border-white/[0.06]">
                    <button
                      onClick={() => openTimelineEditor(c.id as string)}
                      className="flex-1 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 text-xs font-medium text-sky-200 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sliders className="w-3 h-3" /> Edit Timeline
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
                <th className="p-3.5 text-left font-medium">Duration</th>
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
                  <td className="p-3.5 font-mono-tc text-slate-400">{Number(c.duration_seconds || 0).toFixed(0)}s</td>
                  <td className="p-3.5 font-display font-bold text-amber-300">{c.quality_score as number}/99</td>
                  <td className="p-3.5"><span className={`px-2 py-0.5 rounded-md border text-[10px] ${statusColor(c.status as string)}`}>{prettyStatus(c.status as string)}</span></td>
                  <td className="p-3.5 text-right space-x-1.5">
                    <button onClick={() => openTimelineEditor(c.id as string)} className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-200 text-xs cursor-pointer">
                      Edit Timeline
                    </button>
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
      </div>

      {/* Quality-Driven Find Viral Clips Modal (NO arbitrary fixed clip quota!) */}
      {genOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={launchClipFactory} className="w-full max-w-md rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop text-xs">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-white">Find Viral Clips</h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  AI listens to the real speech and keeps only moments worth posting — never forced filler.
                </p>
              </div>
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
                  <label className="block text-slate-400 mb-1">Quality Bar</label>
                  <Select
                    value={genForm.quality_bar}
                    onChange={(v) => setGenForm({ ...genForm, quality_bar: v as 'strict' | 'balanced' | 'generous' })}
                    className="w-full"
                    options={[
                      { value: 'strict', label: 'Strict (Bangers Only)' },
                      { value: 'balanced', label: 'Balanced (Recommended)' },
                      { value: 'generous', label: 'More Options' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Framing Style</label>
                  <Select
                    value={genForm.framing_mode}
                    onChange={(v) => setGenForm({ ...genForm, framing_mode: v })}
                    className="w-full"
                    options={[
                      { value: 'auto', label: 'Auto Face Track (9:16)' },
                      { value: 'active_speaker', label: 'Speaker Vertical Crop' },
                      { value: 'split_2up', label: '2-Speaker Split' },
                      { value: 'panel_safe', label: 'Group Panel Safe' },
                    ]}
                  />
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={genForm.enable_hook_first}
                onClick={() => setGenForm((f) => ({ ...f, enable_hook_first: !f.enable_hook_first }))}
                className={`w-full px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                  genForm.enable_hook_first
                    ? 'bg-amber-400/10 border-amber-400/40 text-amber-100'
                    : 'bg-[#0B111E] border-white/[0.08] text-slate-300'
                }`}
              >
                <div>
                  <div className="font-medium">Auto Cold-Open Hook Tease</div>
                  <div className="text-[11px] text-slate-400">Pull the peak punchline to 0:00 if it beats the start</div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition flex items-center shrink-0 ${
                    genForm.enable_hook_first ? 'bg-amber-400 justify-end' : 'bg-white/10 justify-start'
                  }`}
                >
                  <span className={`w-4 h-4 rounded-full ${genForm.enable_hook_first ? 'bg-[#070A12]' : 'bg-slate-400'}`} />
                </span>
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGenOpen(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-violet-400 hover:bg-violet-300 text-[#070A12] font-semibold cursor-pointer">
                Analyze & Clip
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Multi-Track Clip Studio Timeline Editor */}
      {activeEditorClipId && (
        <ClipTimelineEditor
          clipId={activeEditorClipId}
          isProducer={isProducer}
          onClose={() => setActiveEditorClipId(null)}
          onSaved={(message) => {
            setMsg(message);
            load();
          }}
        />
      )}
    </div>
  );
}

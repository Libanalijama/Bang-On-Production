import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Grid, List, Play, RefreshCw, RotateCw, Scissors, Sliders, Trash2, X } from 'lucide-react';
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

  const runningJobs = jobs.filter((j) => ['queued', 'claimed', 'running'].includes(j.status as string));

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto page-enter">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">Clip factory</h1>
          <p className="text-[13px] text-[#A1A1A6] mt-1">
            Speech transcription, vertical reframing, and clip timeline editing
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => setGenOpen(true)}
              className="h-9 px-4 btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-4 h-4" strokeWidth={1.5} /> Find clips
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="h-9 w-9 btn-secondary inline-flex items-center justify-center cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-[10px] bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[13px] text-[#4CC38A] flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="cursor-pointer"><X className="w-4 h-4" strokeWidth={1.5} /></button>
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-[10px] bg-[#E5484D]/10 border border-[#E5484D]/25 text-[13px] text-[#E5484D] flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="cursor-pointer"><X className="w-4 h-4" strokeWidth={1.5} /></button>
        </div>
      )}

      {/* Quiet Pipeline Stage Strip */}
      <div className="studio-card p-5 space-y-3">
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-medium text-[#EDEDED] inline-flex items-center gap-2">
            {runningJobs.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#E5484D]" />}
            Pipeline status
          </span>
          <span className="font-mono-tc text-[12px] text-[#85858B]">
            {runningJobs.length > 0 ? `${runningJobs.length} running` : 'Idle'}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {FACTORY_STAGES.map((st, idx) => {
            const activeHere = runningJobs.some((j) => st.jobs.includes(j.job_type as string) && j.status === 'running');
            const doneCount = jobs.filter((j) => st.jobs.includes(j.job_type as string) && j.status === 'completed').length;
            return (
              <div
                key={st.key}
                className={`p-3 rounded-[10px] border text-[12px] ${
                  activeHere
                    ? 'bg-[#232325] border-white/[0.16] text-[#EDEDED]'
                    : doneCount > 0
                      ? 'bg-[#141415] border-white/[0.08] text-[#EDEDED]'
                      : 'bg-[#141415] border-white/[0.06] text-[#85858B]'
                }`}
              >
                <div className="flex justify-between font-mono-tc text-[11px] text-[#85858B]">
                  <span>0{idx + 1}</span>
                  <span className={activeHere ? 'text-[#E5484D]' : doneCount > 0 ? 'text-[#4CC38A]' : ''}>
                    {activeHere ? 'Live' : doneCount > 0 ? `${doneCount} done` : '—'}
                  </span>
                </div>
                <div className="font-medium mt-1">{st.label}</div>
                {activeHere && (
                  <div className="h-1 mt-2 rounded-full bg-[#0F0F10] overflow-hidden">
                    <div className="h-full w-2/3 rounded-full progress-active-bar" />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {jobs.some((j) => j.status === 'failed' || j.status === 'running') && (
          <div className="space-y-1.5 pt-2.5 border-t border-white/[0.08]">
            {jobs
              .filter((j) => j.status === 'failed' || j.status === 'running')
              .slice(0, 4)
              .map((j) => (
                <div key={j.id as string} className="flex items-center justify-between text-[12px] bg-[#141415] border border-white/[0.06] px-3 py-2 rounded-[8px]">
                  <span className="text-[#A1A1A6] truncate">
                    {prettyStatus(j.job_type as string)} {j.error_message ? `— ${j.error_message}` : `(${j.progress_pct}%)`}
                  </span>
                  {j.status === 'failed' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api(`/api/jobs/${j.id}/retry`, { method: 'POST' });
                        load();
                      }}
                      className="h-7 px-2.5 btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" strokeWidth={1.5} /> Retry
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Filters & Batch Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={episodeFilter}
            onChange={setEpisodeFilter}
            className="w-44"
            options={[{ value: '', label: 'All episodes' }, ...episodes.map((ep) => ({ value: ep.id as string, label: ep.code as string }))]}
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            className="w-40"
            options={[
              { value: '', label: 'All statuses' },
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
              { value: 'score', label: 'Highest score' },
              { value: 'newest', label: 'Newest' },
              { value: 'duration', label: 'Longest' },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isProducer && clips.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setSelectedIds((prev) =>
                  prev.length === clips.length ? [] : clips.map((c) => c.id as string)
                )
              }
              className="h-9 px-3 btn-secondary text-[12px] cursor-pointer"
            >
              {selectedIds.length === clips.length ? 'Clear selection' : 'Select all'}
            </button>
          )}
          {isProducer && selectedIds.length > 0 && (
            <>
              <button type="button" onClick={() => batchAction('render')} className="h-9 px-3 btn-secondary text-[12px] cursor-pointer">
                Render ({selectedIds.length})
              </button>
              <button type="button" onClick={() => batchAction('approve')} className="h-9 px-3 btn-primary text-[12px] cursor-pointer">
                Approve ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => batchAction('delete')}
                className="h-9 px-3 rounded-[8px] bg-[#E5484D]/12 hover:bg-[#E5484D]/22 border border-[#E5484D]/30 text-[#E5484D] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Delete ({selectedIds.length})
              </button>
            </>
          )}
          <div className="flex bg-[#19191B] p-0.5 rounded-[8px] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`h-8 w-8 rounded-[6px] inline-flex items-center justify-center cursor-pointer transition-colors ${
                viewMode === 'grid' ? 'bg-[#232325] text-[#EDEDED]' : 'text-[#85858B] hover:text-[#EDEDED]'
              }`}
            >
              <Grid className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`h-8 w-8 rounded-[6px] inline-flex items-center justify-center cursor-pointer transition-colors ${
                viewMode === 'list' ? 'bg-[#232325] text-[#EDEDED]' : 'text-[#85858B] hover:text-[#EDEDED]'
              }`}
            >
              <List className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>

      {/* Clip Cards — Video Frames Are The Visual Hero */}
      <div ref={clipsContainerRef}>
        {clips.length === 0 ? (
          <div className="studio-card p-12 text-center text-[13px] text-[#85858B]">
            <Scissors className="w-6 h-6 mx-auto mb-2.5 text-[#85858B]" strokeWidth={1.5} />
            No clips yet. Select <span className="text-[#EDEDED]">Find clips</span> to extract moments from an episode.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {clips.map((c) => {
              const score = Number(c.quality_score || 0);
              const checked = selectedIds.includes(c.id as string);
              const sb = (c.scoring_breakdown as Record<string, unknown>) || {};
              return (
                <div key={c.id as string} className="studio-card studio-card-hover overflow-hidden flex flex-col justify-between">
                  <div className="relative aspect-[9/12] bg-[#0F0F10] flex items-center justify-center overflow-hidden">
                    {c.rendered_media_asset_id ? (
                      <video controls preload="metadata" src={`/api/media/${c.rendered_media_asset_id}/stream`} className="w-full h-full object-cover" />
                    ) : (
                      <div className="text-center p-4 text-[12px] text-[#85858B]">
                        <Play className="w-6 h-6 mx-auto mb-1.5 opacity-50" strokeWidth={1.5} />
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
                      className={`absolute top-3 left-3 w-5 h-5 rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#EDEDED] border-[#EDEDED] text-[#0F0F10]'
                          : 'bg-[#0F0F10]/80 border-white/25 hover:border-white/60 text-transparent'
                      }`}
                      title={checked ? 'Deselect clip' : 'Select clip'}
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </button>

                    <div className="absolute top-3 left-10 flex items-center gap-1">
                      {Boolean(sb.hookFirst) && (
                        <span className="px-1.5 py-0.5 rounded-[5px] bg-[#0F0F10]/85 border border-white/[0.12] text-[#E5A93B] font-mono-tc text-[10px]">
                          Hook
                        </span>
                      )}
                      {Number(sb.beatCount || 1) >= 2 && (
                        <span className="px-1.5 py-0.5 rounded-[5px] bg-[#0F0F10]/85 border border-white/[0.12] text-[#EDEDED] font-mono-tc text-[10px]">
                          {Number(sb.beatCount)} cuts
                        </span>
                      )}
                    </div>

                    {/* Clean Mono Score Plate (No arcade shield!) */}
                    <div className="absolute top-3 right-3 px-2 py-0.5 rounded-[6px] bg-[#0F0F10]/85 border border-white/[0.12] font-mono-tc text-[11px] font-medium text-[#EDEDED]">
                      {score} / 99
                    </div>

                    <div className="absolute bottom-2.5 left-2.5 right-2.5 flex justify-between pointer-events-none">
                      <span className="px-2 py-0.5 rounded-[5px] bg-[#0F0F10]/80 font-mono-tc text-[11px] text-[#EDEDED]">
                        {Number(c.duration_seconds || 0).toFixed(0)}s · {c.aspect_ratio as string}
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-[#0F0F10]/80 text-[11px] text-[#A1A1A6]">
                        {prettyStatus(c.framing_mode as string)}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono-tc text-[11px] text-[#85858B]">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: c.brand_color as string }} />
                        {c.episode_code as string}
                      </span>
                      <span className={`px-2 py-0.5 rounded-[5px] border text-[11px] ${statusColor(c.status as string)}`}>
                        {prettyStatus(c.status as string)}
                      </span>
                    </div>
                    <div className="font-medium text-[14px] text-[#EDEDED] line-clamp-2 leading-snug">{c.suggested_title as string}</div>
                    {Boolean(c.rationale) && (
                      <div className="text-[12px] text-[#85858B] line-clamp-2 leading-relaxed">{String(c.rationale)}</div>
                    )}

                    <div className="flex items-center gap-2 pt-3 border-t border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => openTimelineEditor(c.id as string)}
                        className="flex-1 h-8 btn-secondary text-[12px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sliders className="w-3.5 h-3.5 text-[#A1A1A6]" strokeWidth={1.5} /> Edit timeline
                      </button>
                      {isProducer && c.status !== 'approved' && Boolean(c.rendered_version_id) && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api(`/api/clips/${c.id}/decision`, { method: 'POST', body: { decision: 'approved' } });
                            playTone('milestone');
                            load();
                          }}
                          className="h-8 w-8 rounded-[8px] bg-[#4CC38A]/15 hover:bg-[#4CC38A]/25 border border-[#4CC38A]/30 text-[#4CC38A] inline-flex items-center justify-center cursor-pointer transition-colors"
                          title="Approve"
                        >
                          <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      )}
                      {isProducer && (
                        <button
                          type="button"
                          onClick={() => deleteClip(c.id as string, c.suggested_title as string)}
                          className="h-8 w-8 rounded-[8px] hover:bg-[#E5484D]/15 text-[#85858B] hover:text-[#E5484D] inline-flex items-center justify-center cursor-pointer transition-colors"
                          title="Delete clip"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="studio-card overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-white/[0.08] text-[12px] text-[#85858B]">
                  <th className="p-3.5 text-left font-normal">Clip</th>
                  <th className="p-3.5 text-left font-normal">Episode</th>
                  <th className="p-3.5 text-left font-normal">Duration</th>
                  <th className="p-3.5 text-left font-normal">Score</th>
                  <th className="p-3.5 text-left font-normal">Status</th>
                  <th className="p-3.5 text-right font-normal">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {clips.map((c) => (
                  <tr key={c.id as string} className="hover:bg-[#232325]/50 transition-colors">
                    <td className="p-3.5 font-medium text-[#EDEDED]">{c.suggested_title as string}</td>
                    <td className="p-3.5 font-mono-tc text-[12px] text-[#A1A1A6]">
                      <span className="inline-block w-1.5 h-1.5 rounded-full mr-1.5" style={{ backgroundColor: c.brand_color as string }} />
                      {c.episode_code as string}
                    </td>
                    <td className="p-3.5 font-mono-tc text-[#85858B]">{Number(c.duration_seconds || 0).toFixed(0)}s</td>
                    <td className="p-3.5 font-mono-tc text-[#EDEDED]">{c.quality_score as number} / 99</td>
                    <td className="p-3.5">
                      <span className={`px-2 py-0.5 rounded-[5px] border text-[11px] ${statusColor(c.status as string)}`}>
                        {prettyStatus(c.status as string)}
                      </span>
                    </td>
                    <td className="p-3.5 text-right space-x-2">
                      <button type="button" onClick={() => openTimelineEditor(c.id as string)} className="h-7 px-2.5 btn-secondary text-[12px] cursor-pointer">
                        Edit timeline
                      </button>
                      {isProducer && (
                        <button
                          type="button"
                          onClick={() => deleteClip(c.id as string, c.suggested_title as string)}
                          className="p-1.5 rounded-[6px] text-[#85858B] hover:text-[#E5484D] cursor-pointer align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" strokeWidth={1.5} />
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

      {/* Find Clips Modal */}
      {genOpen && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
          <form onSubmit={launchClipFactory} className="w-full max-w-md rounded-[16px] bg-[#19191B] border border-white/[0.10] p-6 space-y-5 dropdown-pop text-[13px]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-medium text-[#EDEDED]">Find clips</h2>
                <p className="text-[12px] text-[#85858B] mt-1">
                  Transcribes speech locally and extracts high-retention moments without fixed filler quotas.
                </p>
              </div>
              <button type="button" onClick={() => setGenOpen(false)} className="p-1 text-[#85858B] hover:text-[#EDEDED] cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
            <div className="space-y-3.5">
              <div>
                <label className="block text-[12px] text-[#A1A1A6] mb-1.5">Episode</label>
                <Select
                  value={genForm.episode_id}
                  onChange={(v) => setGenForm({ ...genForm, episode_id: v })}
                  className="w-full"
                  options={episodes.map((ep) => ({ value: ep.id as string, label: `${ep.code} — ${ep.title}` }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] text-[#A1A1A6] mb-1.5">Quality bar</label>
                  <Select
                    value={genForm.quality_bar}
                    onChange={(v) => setGenForm({ ...genForm, quality_bar: v as 'strict' | 'balanced' | 'generous' })}
                    className="w-full"
                    options={[
                      { value: 'strict', label: 'Strict' },
                      { value: 'balanced', label: 'Balanced' },
                      { value: 'generous', label: 'More options' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#A1A1A6] mb-1.5">Framing</label>
                  <Select
                    value={genForm.framing_mode}
                    onChange={(v) => setGenForm({ ...genForm, framing_mode: v })}
                    className="w-full"
                    options={[
                      { value: 'auto', label: 'Auto face track' },
                      { value: 'active_speaker', label: 'Speaker 9:16' },
                      { value: 'split_2up', label: '2-speaker split' },
                      { value: 'panel_safe', label: 'Group panel safe' },
                    ]}
                  />
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={genForm.enable_hook_first}
                onClick={() => setGenForm((f) => ({ ...f, enable_hook_first: !f.enable_hook_first }))}
                className="w-full px-3.5 py-3 rounded-[10px] bg-[#141415] border border-white/[0.08] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div>
                  <div className="text-[13px] font-medium text-[#EDEDED]">Auto cold-open hook</div>
                  <div className="text-[12px] text-[#85858B]">Place the punchiest spoken line at 0:00</div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                    genForm.enable_hook_first ? 'bg-[#EDEDED] justify-end' : 'bg-[#232325] justify-start'
                  }`}
                >
                  <span className={`w-4 h-4 rounded-full ${genForm.enable_hook_first ? 'bg-[#0F0F10]' : 'bg-[#85858B]'}`} />
                </span>
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGenOpen(false)} className="h-9 px-4 btn-secondary text-[13px] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="h-9 px-4 btn-primary text-[13px] cursor-pointer">
                Analyze & clip
              </button>
            </div>
          </form>
        </div>
      )}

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

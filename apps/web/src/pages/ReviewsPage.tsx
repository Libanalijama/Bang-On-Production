import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Download,
  Eraser,
  Maximize2,
  MessageSquare,
  Pause,
  Pen,
  Play,
  RotateCcw,
  Scissors,
  Send,
  Share2,
  Square,
  XCircle,
} from 'lucide-react';
import { api, formatShortTime, formatTimecode, prettyStatus, statusColor } from '../lib/api';
import { playTone, setVideoPlayingState } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface Shape {
  tool: 'pen' | 'arrow' | 'rect' | 'ellipse';
  color: string;
  points: Array<{ x: number; y: number }>;
}

interface ReviewComment {
  id: string;
  comment_type: 'timestamp' | 'range' | 'general';
  timestamp_seconds: number | null;
  end_timestamp_seconds: number | null;
  frame_number: number | null;
  body: string;
  category: string;
  priority: string;
  status: string;
  author_name: string | null;
  author_color: string | null;
  created_at: string;
  replies: Array<{ id: string; author_name: string | null; body: string; created_at: string }>;
  annotations: Array<{ id: string; timestamp_seconds: number; shapes: Shape[] }>;
}

interface Props {
  user: AuthUser;
  initialDeliverableId?: string;
  initialVersionId?: string;
  onNavigate: (next: RouteState) => void;
}

export function ReviewsPage({ user, initialDeliverableId, initialVersionId, onNavigate }: Props) {
  const [deliverables, setDeliverables] = useState<Array<Record<string, unknown>>>([]);
  const [selectedDelId, setSelectedDelId] = useState(initialDeliverableId || '');
  const [selectedVersionId, setSelectedVersionId] = useState(initialVersionId || '');
  const [compareVersionId, setCompareVersionId] = useState('');
  const [compareMode, setCompareMode] = useState(false);

  const [versions, setVersions] = useState<Array<Record<string, unknown>>>([]);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchText, setSearchText] = useState('');

  // Cinema Player State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const compareVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const commentInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [rangeEnd, setRangeEnd] = useState<number | null>(null);

  // Canvas Drawing Annotations (normalized 0..1 coords)
  const [drawMode, setDrawMode] = useState(false);
  const [drawTool, setDrawTool] = useState<'pen' | 'arrow' | 'rect' | 'ellipse'>('pen');
  const [drawColor, setDrawColor] = useState('#F43F5E');
  const [draftShapes, setDraftShapes] = useState<Shape[]>([]);
  const drawingRef = useRef<Shape | null>(null);

  // Comment Composer
  const [commentType, setCommentType] = useState<'timestamp' | 'range' | 'general'>('timestamp');
  const [commentBody, setCommentBody] = useState('');
  const [category, setCategory] = useState('pacing');
  const [priority, setPriority] = useState('normal');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [shareUrl, setShareUrl] = useState('');

  const isProducer = hasRole(user, ['admin', 'producer']);
  const canEdit = hasRole(user, ['admin', 'producer', 'editor']);

  async function loadDeliverables() {
    const res = await api<{ deliverables: Array<Record<string, unknown>> }>('/api/reviews');
    const withVersions = res.deliverables;
    setDeliverables(withVersions);
    if (!selectedDelId) {
      const preferred = withVersions.find((d) => ((d.versions as unknown[]) || []).length > 0) || withVersions[0];
      if (preferred) setSelectedDelId(preferred.id as string);
    }
  }

  async function loadVersions(delId: string) {
    if (!delId) return;
    const res = await api<{ versions: Array<Record<string, unknown>> }>(`/api/deliverables/${delId}/versions`);
    setVersions(res.versions);
    if (res.versions.length > 0) {
      const exists = res.versions.some((v) => v.id === selectedVersionId);
      const activeId = exists ? selectedVersionId : (res.versions[0].id as string);
      setSelectedVersionId(activeId);
      if (res.versions.length > 1) {
        const other = res.versions.find((v) => v.id !== activeId);
        if (other) setCompareVersionId(other.id as string);
      }
    } else {
      setSelectedVersionId('');
      setComments([]);
    }
  }

  async function loadComments(verId: string) {
    if (!verId) return;
    const res = await api<{ comments: ReviewComment[] }>(`/api/versions/${verId}/comments`);
    setComments(res.comments);
  }

  useEffect(() => {
    loadDeliverables();
  }, []);

  useEffect(() => {
    if (selectedDelId) loadVersions(selectedDelId);
  }, [selectedDelId]);

  useEffect(() => {
    if (selectedVersionId) loadComments(selectedVersionId);
  }, [selectedVersionId]);

  useEffect(() => {
    return () => setVideoPlayingState(false);
  }, []);

  const activeDel = deliverables.find((d) => d.id === selectedDelId);
  const activeVersion = versions.find((v) => v.id === selectedVersionId);
  const compareVersion = versions.find((v) => v.id === compareVersionId);
  const fps = Number(activeVersion?.fps || 25);

  // Sync Canvas Rendering (draft + active frame annotations within +/- 0.5s)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const visibleShapes: Shape[] = [...draftShapes];
    for (const c of comments) {
      for (const ann of c.annotations || []) {
        if (Math.abs(ann.timestamp_seconds - currentTime) <= 0.6) {
          visibleShapes.push(...ann.shapes);
        }
      }
    }

    for (const sh of visibleShapes) {
      if (!sh.points || sh.points.length === 0) continue;
      ctx.strokeStyle = sh.color || '#F43F5E';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const p0 = sh.points[0];
      const pN = sh.points[sh.points.length - 1];
      const x0 = p0.x * canvas.width;
      const y0 = p0.y * canvas.height;
      const x1 = pN.x * canvas.width;
      const y1 = pN.y * canvas.height;

      ctx.beginPath();
      if (sh.tool === 'pen') {
        ctx.moveTo(x0, y0);
        for (let i = 1; i < sh.points.length; i++) {
          ctx.lineTo(sh.points[i].x * canvas.width, sh.points[i].y * canvas.height);
        }
        ctx.stroke();
      } else if (sh.tool === 'rect') {
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      } else if (sh.tool === 'ellipse') {
        ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sh.tool === 'arrow') {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const head = 14;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - head * Math.cos(angle - Math.PI / 6), y1 - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - head * Math.cos(angle + Math.PI / 6), y1 - head * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      }
    }
  }, [draftShapes, comments, currentTime]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      compareVideoRef.current?.play().catch(() => {});
    } else {
      v.pause();
      compareVideoRef.current?.pause();
    }
  }

  function seekTo(sec: number) {
    const clamped = Math.max(0, Math.min(duration || 99999, sec));
    if (videoRef.current) videoRef.current.currentTime = clamped;
    if (compareVideoRef.current) compareVideoRef.current.currentTime = clamped;
    setCurrentTime(clamped);
  }

  function stepFrame(delta: number) {
    videoRef.current?.pause();
    compareVideoRef.current?.pause();
    seekTo(currentTime + delta / fps);
  }

  function jumpComment(dir: -1 | 1) {
    const timed = comments.filter((c) => c.timestamp_seconds != null).sort((a, b) => (a.timestamp_seconds || 0) - (b.timestamp_seconds || 0));
    if (!timed.length) return;
    if (dir === 1) {
      const next = timed.find((c) => (c.timestamp_seconds || 0) > currentTime + 0.15) || timed[0];
      seekTo(next.timestamp_seconds || 0);
    } else {
      const prev = [...timed].reverse().find((c) => (c.timestamp_seconds || 0) < currentTime - 0.15) || timed[timed.length - 1];
      seekTo(prev.timestamp_seconds || 0);
    }
  }

  // Frame.io Keyboard Shortcuts (Space/K, J/L, Left/Right, ,/., I/O, [/], C, D, F)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'j' || e.key === 'J') {
        seekTo(currentTime - 5);
      } else if (e.key === 'l' || e.key === 'L') {
        seekTo(currentTime + 5);
      } else if (e.key === 'ArrowLeft' || e.key === ',') {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === 'ArrowRight' || e.key === '.') {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key === 'i' || e.key === 'I') {
        setRangeStart(currentTime);
        setCommentType('range');
      } else if (e.key === 'o' || e.key === 'O') {
        setRangeEnd(currentTime);
        setCommentType('range');
      } else if (e.key === '[') {
        jumpComment(-1);
      } else if (e.key === ']') {
        jumpComment(1);
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        videoRef.current?.pause();
        commentInputRef.current?.focus();
      } else if (e.key === 'd' || e.key === 'D') {
        setDrawMode((d) => !d);
      } else if (e.key === 'f' || e.key === 'F') {
        videoRef.current?.requestFullscreen?.().catch(() => {});
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Canvas pointer handlers
  function getNormPoint(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  function handleCanvasDown(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!drawMode) return;
    videoRef.current?.pause();
    const pt = getNormPoint(e);
    drawingRef.current = { tool: drawTool, color: drawColor, points: [pt] };
  }

  function handleCanvasMove(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!drawMode || !drawingRef.current) return;
    const pt = getNormPoint(e);
    if (drawingRef.current.tool === 'pen') {
      drawingRef.current.points.push(pt);
    } else {
      drawingRef.current.points = [drawingRef.current.points[0], pt];
    }
    setDraftShapes((prev) => [...prev.filter((s) => s !== drawingRef.current), { ...drawingRef.current! }]);
  }

  function handleCanvasUp() {
    if (!drawingRef.current) return;
    const finished = drawingRef.current;
    drawingRef.current = null;
    setDraftShapes((prev) => [...prev.slice(0, -1), finished]);
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVersionId || !commentBody.trim()) return;
    setErr('');
    try {
      await api(`/api/versions/${selectedVersionId}/comments`, {
        method: 'POST',
        body: {
          comment_type: commentType,
          timestamp_seconds: commentType === 'general' ? null : (commentType === 'range' && rangeStart != null ? rangeStart : currentTime),
          end_timestamp_seconds: commentType === 'range' ? (rangeEnd ?? currentTime + 5) : null,
          body: commentBody.trim(),
          category,
          priority,
          shapes: draftShapes.length > 0 ? draftShapes : undefined,
        },
      });
      setCommentBody('');
      setDraftShapes([]);
      setDrawMode(false);
      playTone('tick');
      await loadComments(selectedVersionId);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to post comment');
    }
  }

  async function decideVersion(decision: 'approved' | 'changes_requested') {
    if (!selectedVersionId) return;
    const notes = window.prompt(decision === 'approved' ? 'Optional approval note:' : 'Describe required revisions:') || '';
    try {
      await api(`/api/versions/${selectedVersionId}/decision`, {
        method: 'POST',
        body: { decision, notes },
      });
      playTone(decision === 'approved' ? 'milestone' : 'tick');
      setMsg(decision === 'approved' ? 'Version approved for publication!' : 'Revisions requested & editor notified.');
      await loadDeliverables();
      await loadVersions(selectedDelId);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Decision failed');
    }
  }

  async function createManualClipFromRange() {
    if (!activeDel || !activeVersion) return;
    const t0 = rangeStart ?? Math.max(0, currentTime - 5);
    const t1 = rangeEnd ?? Math.min(duration || currentTime + 20, t0 + 25);
    const title = window.prompt('Short-Form Clip Title:', `${activeDel.episode_code} Clip @ ${formatShortTime(t0)}`);
    if (!title) return;
    try {
      const res = await api<{ clipId: string }>(`/api/episodes/${activeDel.episode_id}/clips/manual`, {
        method: 'POST',
        body: {
          source_media_asset_id: activeVersion.media_asset_id,
          start_seconds: Number(t0.toFixed(2)),
          end_seconds: Number(Math.max(t0 + 2, t1).toFixed(2)),
          title,
          aspect_ratio: '9:16',
          framing_mode: 'active_speaker',
          queue_render: true,
        },
      });
      playTone('success');
      setMsg(`Clip created & queued in Clip Factory!`);
      if (window.confirm('Clip created! Open it in Short-Form Studio now?')) {
        onNavigate({ page: 'short-form', clipId: res.clipId });
      }
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to create clip');
    }
  }

  async function generateShareLink() {
    if (!selectedVersionId) return;
    const res = await api<{ shareToken: string; expiresAt: string }>(`/api/versions/${selectedVersionId}/share-link`, {
      method: 'POST',
      body: { expires_in_hours: 72, allow_comments: true, allow_download: false },
    });
    const full = `${window.location.origin}/?shareToken=${res.shareToken}`;
    setShareUrl(full);
    navigator.clipboard?.writeText(full).catch(() => {});
    setMsg(`Created 72h expiring review link (copied to clipboard)`);
  }

  async function downloadPremiereMarkers() {
    if (!selectedVersionId) return;
    const data = await api(`/api/versions/${selectedVersionId}/premiere-markers`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bangon-premiere-markers-${selectedVersionId}.json`;
    a.click();
  }

  const filteredComments = comments.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (searchText && !c.body.toLowerCase().includes(searchText.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="h-[calc(100vh-5.2rem)] flex flex-col gap-2.5">
      {/* Top Frame.io-Style Review Bar */}
      <div className="hud-card px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedDelId}
            onChange={(e) => setSelectedDelId(e.target.value)}
            className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs font-semibold text-white max-w-[280px]"
          >
            {deliverables.map((d) => (
              <option key={d.id as string} value={d.id as string}>
                {d.episode_code as string} · {d.title as string} ({((d.versions as unknown[]) || []).length}v)
              </option>
            ))}
          </select>

          <select
            value={selectedVersionId}
            onChange={(e) => setSelectedVersionId(e.target.value)}
            className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs font-mono-tc text-sky-300"
          >
            {versions.length === 0 ? (
              <option value="">No versions uploaded</option>
            ) : (
              versions.map((v) => (
                <option key={v.id as string} value={v.id as string}>
                  V{v.version_number as number} · {v.label as string} [{prettyStatus(v.approval_status as string)}]
                </option>
              ))
            )}
          </select>

          {activeVersion && (
            <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(activeVersion.approval_status as string)}`}>
              {prettyStatus(activeVersion.approval_status as string)}
            </span>
          )}

          {versions.length >= 2 && (
            <button
              onClick={() => setCompareMode((m) => !m)}
              className={`px-2.5 py-1.5 rounded text-xs border flex items-center gap-1 cursor-pointer ${
                compareMode ? 'bg-sky-500/20 border-sky-400 text-sky-200' : 'bg-slate-800/80 border-slate-700 text-slate-300'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" /> Side-by-Side
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {activeVersion && (
            <>
              <button
                onClick={createManualClipFromRange}
                className="px-2.5 py-1.5 rounded bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                title="Create a short-form clip from the selected range or current timestamp"
              >
                <Scissors className="w-3.5 h-3.5" /> Create Clip
              </button>
              <button
                onClick={downloadPremiereMarkers}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Premiere Markers
              </button>
              {isProducer && (
                <>
                  <button
                    onClick={generateShareLink}
                    className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" /> Share Link
                  </button>
                  <button
                    onClick={() => decideVersion('changes_requested')}
                    className="px-2.5 py-1.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Revisions
                  </button>
                  <button
                    onClick={() => decideVersion('approved')}
                    className="px-3 py-1.5 rounded bg-emerald-400 hover:bg-emerald-300 text-[#070A12] text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve V{activeVersion.version_number as number}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {msg && <div className="px-3 py-1.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-300 shrink-0">{msg} {shareUrl && <code className="ml-2 text-sky-300">{shareUrl}</code>}</div>}
      {err && <div className="px-3 py-1.5 rounded bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 shrink-0">{err}</div>}

      {/* Main Split: Cinema Player + Comment Inspector */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* LEFT: Cinema Video Player + Canvas Annotations + Timeline */}
        <div className="lg:col-span-8 hud-card p-3 flex flex-col min-h-0 bg-[#070A12]">
          {!activeVersion ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-slate-400 p-8">
              <MessageSquare className="w-10 h-10 text-slate-700 mb-2" />
              No video version uploaded for this deliverable yet.
              {activeDel && (
                <button
                  onClick={() => onNavigate({ page: 'episodes', episodeId: activeDel.episode_id as string, episodeTab: 'versions' })}
                  className="mt-3 px-3.5 py-2 rounded-lg bg-sky-400 text-[#070A12] font-bold text-xs cursor-pointer"
                >
                  Upload First Cut in Episode Workspace
                </button>
              )}
            </div>
          ) : (
            <>
              <div className={`flex-1 min-h-0 grid ${compareMode ? 'grid-cols-2 gap-2' : 'grid-cols-1'} items-center`}>
                <div className="relative w-full h-full bg-black rounded-lg overflow-hidden flex items-center justify-center">
                  <video
                    ref={videoRef}
                    src={`/api/media/${activeVersion.media_asset_id}/stream?preferProxy=true`}
                    onPlay={() => {
                      setPlaying(true);
                      setVideoPlayingState(true);
                    }}
                    onPause={() => {
                      setPlaying(false);
                      setVideoPlayingState(false);
                    }}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || Number(activeVersion.duration_seconds || 0))}
                    className="max-w-full max-h-full object-contain"
                  />
                  {/* Normalized Frame Annotation Canvas */}
                  <canvas
                    ref={canvasRef}
                    width={1280}
                    height={720}
                    onMouseDown={handleCanvasDown}
                    onMouseMove={handleCanvasMove}
                    onMouseUp={handleCanvasUp}
                    className={`absolute inset-0 w-full h-full ${drawMode ? 'cursor-crosshair' : 'pointer-events-none'}`}
                  />
                  {compareMode && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-sky-300 font-mono-tc text-[11px]">
                      V{activeVersion.version_number as number}
                    </span>
                  )}
                </div>

                {compareMode && compareVersion && (
                  <div className="relative w-full h-full bg-black rounded-lg overflow-hidden flex items-center justify-center">
                    <video
                      ref={compareVideoRef}
                      muted
                      src={`/api/media/${compareVersion.media_asset_id}/stream?preferProxy=true`}
                      className="max-w-full max-h-full object-contain"
                    />
                    <select
                      value={compareVersionId}
                      onChange={(e) => setCompareVersionId(e.target.value)}
                      className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 border border-slate-700 text-amber-300 font-mono-tc text-[11px]"
                    >
                      {versions.filter((v) => v.id !== selectedVersionId).map((v) => (
                        <option key={v.id as string} value={v.id as string}>Compare V{v.version_number as number}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Timeline Scrubber with Comment Pins & Range Highlight */}
              <div className="mt-3 space-y-2 shrink-0">
                <div
                  className="relative h-7 bg-[#0C1220] rounded-md border border-slate-800 cursor-pointer flex items-center px-1"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    seekTo(pct * (duration || 1));
                  }}
                >
                  {/* Range In/Out Band */}
                  {rangeStart != null && rangeEnd != null && duration > 0 && (
                    <div
                      className="absolute top-0 bottom-0 bg-violet-500/25 border-x border-violet-400"
                      style={{
                        left: `${(Math.min(rangeStart, rangeEnd) / duration) * 100}%`,
                        width: `${(Math.abs(rangeEnd - rangeStart) / duration) * 100}%`,
                      }}
                    />
                  )}
                  {/* Playhead Progress */}
                  <div
                    className="h-1.5 bg-sky-400 rounded-full pointer-events-none"
                    style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
                  />
                  {/* Comment Pins */}
                  {duration > 0 &&
                    comments
                      .filter((c) => c.timestamp_seconds != null)
                      .map((c) => (
                        <button
                          key={c.id}
                          title={`${formatShortTime(c.timestamp_seconds)}: ${c.body}`}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            seekTo(c.timestamp_seconds || 0);
                          }}
                          className={`absolute top-1 w-2.5 h-2.5 -ml-1 rounded-full border border-black cursor-pointer ${
                            c.status === 'resolved'
                              ? 'bg-emerald-400'
                              : c.priority === 'critical'
                                ? 'bg-rose-500'
                                : 'bg-amber-400'
                          }`}
                          style={{ left: `${Math.min(99, ((c.timestamp_seconds || 0) / duration) * 100)}%` }}
                        />
                      ))}
                </div>

                {/* Transport & Annotation Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button onClick={togglePlay} className="p-1.5 rounded bg-sky-400 text-[#070A12] cursor-pointer" title="Play/Pause (Space)">
                      {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button onClick={() => stepFrame(-1)} className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 font-mono-tc cursor-pointer" title="Previous frame (←)">
                      -1f
                    </button>
                    <button onClick={() => stepFrame(1)} className="px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-700 font-mono-tc cursor-pointer" title="Next frame (→)">
                      +1f
                    </button>
                    <span className="px-2.5 py-1 rounded bg-[#0C1220] border border-slate-800 font-mono-tc text-sky-300">
                      {formatTimecode(currentTime, fps)} / {formatTimecode(duration, fps)}
                    </span>
                    <select
                      value={playbackRate}
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        setPlaybackRate(r);
                        if (videoRef.current) videoRef.current.playbackRate = r;
                        if (compareVideoRef.current) compareVideoRef.current.playbackRate = r;
                      }}
                      className="px-2 py-1 rounded bg-slate-800 border border-slate-700 font-mono-tc text-[11px]"
                    >
                      {[0.5, 1, 1.25, 1.5, 2].map((r) => (
                        <option key={r} value={r}>{r}x</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    <button onClick={() => jumpComment(-1)} title="Prev Comment ([)" className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer">
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => jumpComment(1)} title="Next Comment (])" className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer">
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setRangeStart(currentTime);
                        setCommentType('range');
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono-tc text-[11px] cursor-pointer"
                      title="Set Range In (I)"
                    >
                      In {rangeStart != null ? formatShortTime(rangeStart) : ''}
                    </button>
                    <button
                      onClick={() => {
                        setRangeEnd(currentTime);
                        setCommentType('range');
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono-tc text-[11px] cursor-pointer"
                      title="Set Range Out (O)"
                    >
                      Out {rangeEnd != null ? formatShortTime(rangeEnd) : ''}
                    </button>

                    {/* Canvas Drawing Tools */}
                    <button
                      onClick={() => setDrawMode((d) => !d)}
                      title="Toggle Frame Annotation (D)"
                      className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer ${
                        drawMode ? 'bg-rose-500/20 border-rose-400 text-rose-200' : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Pen className="w-3 h-3" /> Annotate
                    </button>
                    {drawMode && (
                      <>
                        {(['pen', 'arrow', 'rect', 'ellipse'] as const).map((t) => (
                          <button
                            key={t}
                            onClick={() => setDrawTool(t)}
                            className={`p-1 rounded cursor-pointer ${drawTool === t ? 'bg-sky-400 text-[#070A12]' : 'bg-slate-800 text-slate-300'}`}
                            title={t}
                          >
                            {t === 'pen' && <Pen className="w-3 h-3" />}
                            {t === 'arrow' && <ArrowRight className="w-3 h-3" />}
                            {t === 'rect' && <Square className="w-3 h-3" />}
                            {t === 'ellipse' && <Circle className="w-3 h-3" />}
                          </button>
                        ))}
                        <input type="color" value={drawColor} onChange={(e) => setDrawColor(e.target.value)} className="w-6 h-6 bg-transparent cursor-pointer" />
                        <button onClick={() => setDraftShapes([])} title="Clear drawings" className="p-1 rounded bg-slate-800 text-slate-300 cursor-pointer">
                          <Eraser className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button onClick={() => videoRef.current?.requestFullscreen?.().catch(() => {})} title="Fullscreen (F)" className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer">
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* RIGHT: Frame.io Timestamped Comments Panel */}
        <div className="lg:col-span-4 hud-card p-3 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800 shrink-0">
            <span className="font-display text-xs uppercase tracking-wider font-bold text-white">
              Version Comments ({filteredComments.length})
            </span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2 py-1 rounded bg-[#070A12] border border-slate-700 text-[11px]"
            >
              <option value="all">All</option>
              <option value="open">Open</option>
              <option value="addressed">Addressed</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>

          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter comments..."
            className="mt-2 px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-800 text-xs shrink-0"
          />

          <div className="flex-1 overflow-y-auto space-y-2.5 my-2.5 pr-1">
            {filteredComments.map((c) => (
              <div
                key={c.id}
                className="p-2.5 rounded-lg bg-[#080D18] border border-slate-800 hover:border-slate-700 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5">
                    {c.timestamp_seconds != null && (
                      <button
                        onClick={() => seekTo(c.timestamp_seconds!)}
                        className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-mono-tc text-[11px] font-bold hover:bg-sky-500/30 cursor-pointer"
                      >
                        {formatShortTime(c.timestamp_seconds)}
                        {c.end_timestamp_seconds ? `–${formatShortTime(c.end_timestamp_seconds)}` : ''}
                      </button>
                    )}
                    <span className="font-semibold text-white">{c.author_name || 'Reviewer'}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-400 uppercase">{c.category}</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold ${statusColor(c.status)}`}>
                    {c.status}
                  </span>
                </div>

                <div className="text-slate-200 leading-relaxed">{c.body}</div>
                {c.annotations.length > 0 && (
                  <div className="text-[10px] text-rose-300 font-mono-tc">
                    ✎ Frame annotation attached ({c.annotations[0].shapes.length} stroke(s)) — click timestamp to view
                  </div>
                )}

                {/* Workflow Action Controls */}
                <div className="flex items-center gap-1.5 pt-1">
                  {canEdit && c.status === 'open' && (
                    <button
                      onClick={async () => {
                        await api(`/api/comments/${c.id}`, { method: 'PATCH', body: { status: 'addressed' } });
                        loadComments(selectedVersionId);
                      }}
                      className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] cursor-pointer"
                    >
                      Mark Addressed
                    </button>
                  )}
                  {isProducer && c.status !== 'resolved' && (
                    <button
                      onClick={async () => {
                        await api(`/api/comments/${c.id}`, { method: 'PATCH', body: { status: 'resolved' } });
                        playTone('tick');
                        loadComments(selectedVersionId);
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] flex items-center gap-0.5 cursor-pointer"
                    >
                      <Check className="w-3 h-3" /> Resolve
                    </button>
                  )}
                  {isProducer && c.status === 'resolved' && (
                    <button
                      onClick={async () => {
                        await api(`/api/comments/${c.id}`, { method: 'PATCH', body: { status: 'reopened' } });
                        loadComments(selectedVersionId);
                      }}
                      className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] flex items-center gap-0.5 cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> Reopen
                    </button>
                  )}
                </div>

                {/* Threaded Replies */}
                {c.replies.length > 0 && (
                  <div className="pl-3 border-l border-slate-700 space-y-1 mt-1.5">
                    {c.replies.map((r) => (
                      <div key={r.id} className="text-[11px]">
                        <span className="font-semibold text-slate-300">{r.author_name || 'User'}: </span>
                        <span className="text-slate-400">{r.body}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-1 pt-1">
                  <input
                    value={replyDrafts[c.id] || ''}
                    onChange={(e) => setReplyDrafts({ ...replyDrafts, [c.id]: e.target.value })}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && replyDrafts[c.id]?.trim()) {
                        await api(`/api/comments/${c.id}/replies`, { method: 'POST', body: { body: replyDrafts[c.id] } });
                        setReplyDrafts({ ...replyDrafts, [c.id]: '' });
                        loadComments(selectedVersionId);
                      }
                    }}
                    placeholder="Reply and press Enter..."
                    className="flex-1 px-2 py-1 rounded bg-[#070A12] border border-slate-800 text-[11px]"
                  />
                </div>
              </div>
            ))}
            {filteredComments.length === 0 && (
              <div className="text-center py-8 text-xs text-slate-500">
                Pause the video and press <kbd className="px-1 py-0.5 rounded bg-slate-800">C</kbd> to leave a frame-accurate comment on this version.
              </div>
            )}
          </div>

          {/* Comment Composer */}
          {activeVersion && (
            <form onSubmit={submitComment} className="pt-2 border-t border-slate-800 space-y-2 shrink-0">
              <div className="flex items-center gap-1.5 text-[11px]">
                <select value={commentType} onChange={(e) => setCommentType(e.target.value as 'timestamp' | 'range' | 'general')} className="px-2 py-1 rounded bg-[#070A12] border border-slate-700">
                  <option value="timestamp">@ {formatShortTime(currentTime)}</option>
                  <option value="range">Range ({formatShortTime(rangeStart ?? currentTime)}–{formatShortTime(rangeEnd ?? currentTime + 5)})</option>
                  <option value="general">General</option>
                </select>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-2 py-1 rounded bg-[#070A12] border border-slate-700">
                  {['pacing', 'audio', 'graphics', 'camera', 'clip_idea', 'color', 'caption', 'general'].map((cat) => (
                    <option key={cat} value={cat}>{prettyStatus(cat)}</option>
                  ))}
                </select>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className="px-2 py-1 rounded bg-[#070A12] border border-slate-700">
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              {draftShapes.length > 0 && (
                <div className="text-[10px] text-rose-300 font-mono-tc">
                  ✎ {draftShapes.length} frame drawing stroke(s) ready to attach
                </div>
              )}
              <div className="flex gap-1.5">
                <textarea
                  ref={commentInputRef}
                  rows={2}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  onFocus={() => videoRef.current?.pause()}
                  placeholder="Leave timestamped note (e.g. 'Shorten intro & add stat graphic')..."
                  className="flex-1 px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700 text-xs resize-none"
                />
                <button type="submit" className="px-3 rounded bg-sky-400 hover:bg-sky-300 text-[#070A12] font-bold flex items-center justify-center cursor-pointer">
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

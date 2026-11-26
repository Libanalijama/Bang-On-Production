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
  Trash2,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import { Select } from '../components/Select';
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
  author_id: string | null;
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
  const [scrubbing, setScrubbing] = useState(false);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const [playbackRate, setPlaybackRate] = useState('1');
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [rangeEnd, setRangeEnd] = useState<number | null>(null);

  // Canvas Drawing Annotations
  const [drawMode, setDrawMode] = useState(false);
  const [drawTool, setDrawTool] = useState<'pen' | 'arrow' | 'rect' | 'ellipse'>('pen');
  const [drawColor, setDrawColor] = useState('#E5484D');
  const [draftShapes, setDraftShapes] = useState<Shape[]>([]);
  const drawingRef = useRef<Shape | null>(null);

  // Comment Composer — ALWAYS defaults to 'timestamp'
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
    setDeliverables(res.deliverables);
    if (!selectedDelId) {
      const preferred = res.deliverables.find((d) => ((d.versions as unknown[]) || []).length > 0) || res.deliverables[0];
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

  const orderedRange =
    rangeStart != null && rangeEnd != null
      ? [Math.min(rangeStart, rangeEnd), Math.max(rangeStart, rangeEnd)]
      : null;

  function clearInOut() {
    setRangeStart(null);
    setRangeEnd(null);
    setCommentType('timestamp');
  }

  // Sync Canvas Rendering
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
      // Moving forward in the video resets composer mode to default Timestamp
      setCommentType('timestamp');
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
    // Reset to timestamp mode whenever user moves to a new point in the timeline
    if (!commentBody.trim()) setCommentType('timestamp');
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

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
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
      const startSec =
        commentType === 'general'
          ? null
          : commentType === 'range' && orderedRange
            ? orderedRange[0]
            : commentType === 'range' && rangeStart != null
              ? rangeStart
              : currentTime;
      const endSec =
        commentType === 'range'
          ? orderedRange
            ? orderedRange[1]
            : (rangeEnd ?? currentTime + 5)
          : null;

      await api(`/api/versions/${selectedVersionId}/comments`, {
        method: 'POST',
        body: {
          comment_type: commentType,
          timestamp_seconds: startSec,
          end_timestamp_seconds: endSec,
          body: commentBody.trim(),
          category,
          priority,
          shapes: draftShapes.length > 0 ? draftShapes : undefined,
        },
      });
      setCommentBody('');
      setDraftShapes([]);
      setDrawMode(false);
      // Always reset back to default Timestamp after posting (never carry over Range/General!)
      setCommentType('timestamp');
      setRangeStart(null);
      setRangeEnd(null);
      playTone('tick');
      await loadComments(selectedVersionId);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to post comment');
    }
  }

  async function deleteComment(id: string) {
    await api(`/api/comments/${id}`, { method: 'DELETE' });
    playTone('tick');
    await loadComments(selectedVersionId);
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
      setMsg(decision === 'approved' ? 'Version approved.' : 'Revisions requested.');
      await loadDeliverables();
      await loadVersions(selectedDelId);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Decision failed');
    }
  }

  async function undoApproval() {
    if (!selectedVersionId) return;
    await api(`/api/versions/${selectedVersionId}/revoke-approval`, { method: 'POST' });
    playTone('tick');
    setMsg('Approval undone — version returned to review.');
    await loadDeliverables();
    await loadVersions(selectedDelId);
  }

  async function createManualClipFromRange() {
    if (!activeDel || !activeVersion) return;
    const t0 = orderedRange ? orderedRange[0] : (rangeStart ?? Math.max(0, currentTime - 5));
    const t1 = orderedRange ? orderedRange[1] : (rangeEnd ?? Math.min(duration || currentTime + 20, t0 + 25));
    const title = window.prompt('Clip title:', `${activeDel.episode_code} Clip @ ${formatShortTime(t0)}`);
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
      clearInOut();
      playTone('success');
      setMsg('Clip queued in Clip Factory.');
      if (window.confirm('Clip created! Open it in Clip Factory now?')) {
        onNavigate({ page: 'short-form', clipId: res.clipId });
      }
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to create clip');
    }
  }

  async function generateShareLink() {
    if (!selectedVersionId) return;
    const res = await api<{ shareToken: string }>(`/api/versions/${selectedVersionId}/share-link`, {
      method: 'POST',
      body: { expires_in_hours: 72, allow_comments: true, allow_download: false },
    });
    const full = `${window.location.origin}/?shareToken=${res.shareToken}`;
    setShareUrl(full);
    navigator.clipboard?.writeText(full).catch(() => {});
    setMsg('72h share link copied');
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

  const hasRange = rangeStart != null || rangeEnd != null;

  return (
    <div className="min-h-[580px] h-[calc(100vh-5.5rem)] flex flex-col gap-3 page-enter">
      {/* Review Header */}
      <div className="hud-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <Select
            value={selectedDelId}
            onChange={setSelectedDelId}
            size="sm"
            className="w-64"
            placeholder="Select video..."
            options={deliverables.map((d) => ({
              value: d.id as string,
              label: `${d.episode_code} · ${d.title}`,
              dotColor: d.brand_color as string,
            }))}
          />

          <Select
            value={selectedVersionId}
            onChange={setSelectedVersionId}
            size="sm"
            className="w-48"
            placeholder="No versions"
            options={versions.map((v) => ({
              value: v.id as string,
              label: `V${v.version_number} · ${prettyStatus(v.approval_status as string)}`,
            }))}
          />

          {activeVersion && (
            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(activeVersion.approval_status as string)}`}>
              {prettyStatus(activeVersion.approval_status as string)}
            </span>
          )}

          {versions.length >= 2 && (
            <button
              onClick={() => setCompareMode((m) => !m)}
              className={`h-8 px-2.5 rounded-lg text-[12px] border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                compareMode ? 'nav-active border-[rgba(237,237,237,0.18)] text-[#EDEDED]' : 'btn-secondary text-[#A1A1A6] hover:text-[#EDEDED]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Compare
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {activeVersion && (
            <>
              <button
                onClick={createManualClipFromRange}
                className="h-8 px-2.5 rounded-lg btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Create clip
              </button>
              <button
                onClick={downloadPremiereMarkers}
                className="h-8 px-2.5 rounded-lg btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                title="Export timeline markers for Adobe Premiere Pro"
              >
                <Download className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Markers
              </button>
              {isProducer && (
                <>
                  <button
                    onClick={generateShareLink}
                    className="h-8 px-2.5 rounded-lg btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Share
                  </button>
                  {activeVersion.approval_status === 'approved' ? (
                    <button
                      onClick={undoApproval}
                      className="h-8 px-2.5 rounded-lg btn-secondary text-[#E5A93B] text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Undo approval
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => decideVersion('changes_requested')}
                        className="h-8 px-2.5 rounded-lg btn-secondary text-[#E5484D] hover:bg-[#E5484D]/12 text-[12px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} /> Revisions
                      </button>
                      <button
                        onClick={() => decideVersion('approved')}
                        className="h-8 px-3 rounded-lg btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Approve
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>

      {msg && (
        <div className="px-3.5 py-2 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[12px] text-[#EDEDED] shrink-0 flex items-center justify-between">
          <span>{msg} {shareUrl && <code className="ml-2 font-mono-tc text-[#A1A1A6]">{shareUrl}</code>}</span>
          <button onClick={() => { setMsg(''); setShareUrl(''); }} className="text-[#85858B] hover:text-[#EDEDED] cursor-pointer"><X className="w-3.5 h-3.5" strokeWidth={1.5} /></button>
        </div>
      )}
      {err && <div className="px-3.5 py-2 rounded-lg bg-[#E5484D]/10 border border-[#E5484D]/25 text-[12px] text-[#E5484D] shrink-0">{err}</div>}

      {/* Cinema Split */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* Video Theatre */}
        <div className="lg:col-span-8 hud-card p-3.5 flex flex-col min-h-0 bg-[#0F0F10]">
          {!activeVersion ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-[13px] text-[#85858B] p-8">
              <MessageSquare className="w-8 h-8 text-[#606066] mb-2.5" strokeWidth={1.5} />
              No cut uploaded for this deliverable yet
              {activeDel && (
                <button
                  onClick={() => onNavigate({ page: 'episodes', episodeId: activeDel.episode_id as string, episodeTab: 'versions' })}
                  className="mt-3.5 h-9 px-4 rounded-lg btn-primary text-[13px] cursor-pointer"
                >
                  Upload first cut
                </button>
              )}
            </div>
          ) : (
            <>
              <div className={`flex-1 min-h-0 grid ${compareMode ? 'grid-cols-2 gap-2.5' : 'grid-cols-1'} items-center`}>
                <div className="relative w-full h-full bg-black rounded-lg overflow-hidden flex items-center justify-center border border-[rgba(237,237,237,0.06)]">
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
                  <canvas
                    ref={canvasRef}
                    width={1280}
                    height={720}
                    onMouseDown={handleCanvasDown}
                    onMouseMove={handleCanvasMove}
                    onMouseUp={handleCanvasUp}
                    className={`absolute inset-0 w-full h-full ${drawMode ? 'cursor-crosshair' : 'pointer-events-none'}`}
                  />
                </div>

                {compareMode && compareVersion && (
                  <div className="relative w-full h-full bg-black rounded-lg overflow-hidden flex items-center justify-center border border-[rgba(237,237,237,0.06)]">
                    <video
                      ref={compareVideoRef}
                      muted
                      src={`/api/media/${compareVersion.media_asset_id}/stream?preferProxy=true`}
                      className="max-w-full max-h-full object-contain"
                    />
                    <div className="absolute top-2.5 left-2.5">
                      <Select
                        value={compareVersionId}
                        onChange={setCompareVersionId}
                        size="sm"
                        className="w-36"
                        options={versions
                          .filter((v) => v.id !== selectedVersionId)
                          .map((v) => ({ value: v.id as string, label: `Compare V${v.version_number}` }))}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Smooth Draggable Broadcast Timeline Scrubber */}
              <div className="mt-3 space-y-2.5 shrink-0 select-none">
                <div
                  ref={scrubberRef}
                  className="relative h-8 bg-[#141415] rounded-lg border border-[rgba(237,237,237,0.08)] cursor-ew-resize flex items-center px-1.5 group"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setScrubbing(true);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    seekTo(pct * (duration || 1));
                  }}
                  onPointerMove={(e) => {
                    if (!scrubbing) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    seekTo(pct * (duration || 1));
                  }}
                  onPointerUp={(e) => {
                    if (scrubbing) {
                      setScrubbing(false);
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  onPointerCancel={() => setScrubbing(false)}
                >
                  {orderedRange && duration > 0 && (
                    <div
                      className="absolute top-0 bottom-0 bg-[#EDEDED]/12 border-x border-[#EDEDED]/45 pointer-events-none"
                      style={{
                        left: `${(orderedRange[0] / duration) * 100}%`,
                        width: `${((orderedRange[1] - orderedRange[0]) / duration) * 100}%`,
                      }}
                    />
                  )}
                  <div className="w-full h-1.5 bg-[#232325] rounded-full overflow-hidden pointer-events-none">
                    <div
                      className="h-full bg-[#EDEDED]/75 rounded-full"
                      style={{ width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%` }}
                    />
                  </div>
                  {/* Bang On Crimson Broadcast Playhead Thumb */}
                  <div
                    className="pointer-events-none absolute top-0.5 bottom-0.5 w-3 -ml-1.5 flex items-center justify-center"
                    style={{ left: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%` }}
                  >
                    <div className={`w-3 h-3 rounded-full bg-[#E5484D] border-2 border-[#0F0F10] transition-transform ${scrubbing ? 'scale-125' : 'group-hover:scale-110'}`} />
                  </div>
                  {duration > 0 &&
                    comments
                      .filter((c) => c.timestamp_seconds != null)
                      .map((c) => (
                        <button
                          key={c.id}
                          title={`${formatShortTime(c.timestamp_seconds)}: ${c.body}`}
                          onPointerDown={(ev) => ev.stopPropagation()}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            seekTo(c.timestamp_seconds || 0);
                          }}
                          className={`absolute top-1 w-2 h-2 -ml-1 rounded-full border border-[#0F0F10] cursor-pointer z-10 ${
                            c.status === 'resolved' ? 'bg-[#4CC38A]' : c.priority === 'critical' ? 'bg-[#E5484D]' : 'bg-[#E5A93B]'
                          }`}
                          style={{ left: `${Math.min(99, ((c.timestamp_seconds || 0) / duration) * 100)}%` }}
                        />
                      ))}
                </div>

                {/* Transport + In/Out + Drawing Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-1.5">
                    <button onClick={togglePlay} className="h-8 w-8 rounded-lg btn-primary inline-flex items-center justify-center cursor-pointer" title="Play/Pause (Space)">
                      {playing ? <Pause className="w-3.5 h-3.5" strokeWidth={1.75} /> : <Play className="w-3.5 h-3.5" strokeWidth={1.75} />}
                    </button>
                    <button onClick={() => stepFrame(-1)} className="h-8 px-2 rounded-lg btn-secondary font-mono-tc text-[11px] cursor-pointer">-1f</button>
                    <button onClick={() => stepFrame(1)} className="h-8 px-2 rounded-lg btn-secondary font-mono-tc text-[11px] cursor-pointer">+1f</button>
                    <span className="h-8 px-2.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] font-mono-tc text-[12px] text-[#EDEDED] inline-flex items-center">
                      {formatTimecode(currentTime, fps)} <span className="text-[#606066] mx-1">/</span> <span className="text-[#85858B]">{formatTimecode(duration, fps)}</span>
                    </span>
                    <Select
                      value={playbackRate}
                      onChange={(val) => {
                        setPlaybackRate(val);
                        const r = Number(val);
                        if (videoRef.current) videoRef.current.playbackRate = r;
                        if (compareVideoRef.current) compareVideoRef.current.playbackRate = r;
                      }}
                      size="sm"
                      menuDirection="up"
                      className="w-16"
                      options={['0.5', '1', '1.25', '1.5', '2'].map((r) => ({ value: r, label: `${r}x` }))}
                    />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button onClick={() => jumpComment(-1)} title="Previous comment ([)" className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer">
                      <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button onClick={() => jumpComment(1)} title="Next comment (])" className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer">
                      <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>

                    {/* Range In / Out + Clear Button */}
                    <div className="flex items-center gap-1 bg-[#141415] border border-[rgba(237,237,237,0.08)] rounded-lg p-0.5">
                      <button
                        onClick={() => {
                          setRangeStart(currentTime);
                          setCommentType('range');
                        }}
                        className={`px-2 py-1 rounded-md font-mono-tc text-[11px] cursor-pointer transition-colors ${
                          rangeStart != null ? 'bg-[#232325] text-[#EDEDED]' : 'text-[#85858B] hover:text-[#EDEDED]'
                        }`}
                        title="Set In Point (I)"
                      >
                        In {rangeStart != null ? formatShortTime(rangeStart) : ''}
                      </button>
                      <button
                        onClick={() => {
                          setRangeEnd(currentTime);
                          setCommentType('range');
                        }}
                        className={`px-2 py-1 rounded-md font-mono-tc text-[11px] cursor-pointer transition-colors ${
                          rangeEnd != null ? 'bg-[#232325] text-[#EDEDED]' : 'text-[#85858B] hover:text-[#EDEDED]'
                        }`}
                        title="Set Out Point (O)"
                      >
                        Out {rangeEnd != null ? formatShortTime(rangeEnd) : ''}
                      </button>
                      {hasRange && (
                        <button
                          onClick={clearInOut}
                          className="px-1.5 py-1 rounded-md text-[11px] text-[#E5484D] hover:bg-[#E5484D]/12 inline-flex items-center gap-0.5 cursor-pointer"
                          title="Clear In & Out points"
                        >
                          <X className="w-3 h-3" strokeWidth={1.5} /> Clear
                        </button>
                      )}
                    </div>

                    {/* Drawing Tools */}
                    <button
                      onClick={() => setDrawMode((d) => !d)}
                      title="Draw on frame (D)"
                      className={`h-8 px-2.5 rounded-lg border text-[12px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        drawMode ? 'bg-[#E5484D]/15 border-[#E5484D]/40 text-[#EDEDED]' : 'btn-secondary text-[#A1A1A6]'
                      }`}
                    >
                      <Pen className="w-3 h-3" strokeWidth={1.5} /> Draw
                    </button>
                    {drawMode && (
                      <>
                        {(['pen', 'arrow', 'rect', 'ellipse'] as const).map((t) => (
                          <button
                            key={t}
                            onClick={() => setDrawTool(t)}
                            className={`h-8 w-8 rounded-lg inline-flex items-center justify-center cursor-pointer ${drawTool === t ? 'btn-primary' : 'btn-secondary'}`}
                            title={t}
                          >
                            {t === 'pen' && <Pen className="w-3 h-3" strokeWidth={1.5} />}
                            {t === 'arrow' && <ArrowRight className="w-3 h-3" strokeWidth={1.5} />}
                            {t === 'rect' && <Square className="w-3 h-3" strokeWidth={1.5} />}
                            {t === 'ellipse' && <Circle className="w-3 h-3" strokeWidth={1.5} />}
                          </button>
                        ))}
                        <input type="color" value={drawColor} onChange={(e) => setDrawColor(e.target.value)} className="w-6 h-6 bg-transparent cursor-pointer" />
                        <button onClick={() => setDraftShapes([])} title="Clear drawing" className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer">
                          <Eraser className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                      </>
                    )}
                    <button onClick={() => videoRef.current?.requestFullscreen?.().catch(() => {})} title="Fullscreen (F)" className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer">
                      <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Comments Panel */}
        <div className="lg:col-span-4 hud-card p-3.5 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[rgba(237,237,237,0.08)] shrink-0">
            <span className="text-[14px] font-medium text-[#EDEDED]">Comments ({filteredComments.length})</span>
            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              size="sm"
              className="w-28"
              options={[
                { value: 'all', label: 'All' },
                { value: 'open', label: 'Open' },
                { value: 'addressed', label: 'Addressed' },
                { value: 'resolved', label: 'Resolved' },
              ]}
            />
          </div>

          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search comments..."
            className="mt-2.5 h-8 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[12px] text-[#EDEDED] placeholder:text-[#606066] shrink-0 focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
          />

          <div className="flex-1 min-h-[120px] overflow-y-auto space-y-2.5 my-3 pr-1">
            {filteredComments.map((c) => (
              <div key={c.id} className="p-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] text-[12px] space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {c.timestamp_seconds != null && (
                      <button
                        onClick={() => seekTo(c.timestamp_seconds!)}
                        className="px-2 py-0.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[#EDEDED] font-mono-tc text-[11px] font-medium hover:bg-[#2C2C30] cursor-pointer transition-colors"
                      >
                        {formatShortTime(c.timestamp_seconds)}
                        {c.end_timestamp_seconds ? `–${formatShortTime(c.end_timestamp_seconds)}` : ''}
                      </button>
                    )}
                    <span className="font-medium text-[#EDEDED]">{c.author_name || 'Reviewer'}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#19191B] border border-[rgba(237,237,237,0.06)] text-[10px] text-[#85858B]">{prettyStatus(c.category)}</span>
                    {c.annotations.length > 0 && (
                      <button
                        onClick={() => c.timestamp_seconds != null && seekTo(c.timestamp_seconds)}
                        className="px-1.5 py-0.5 rounded bg-[#E5484D]/15 text-[#E5484D] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pen className="w-2.5 h-2.5" strokeWidth={1.5} /> Drawing
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] ${statusColor(c.status)}`}>
                      {prettyStatus(c.status)}
                    </span>
                    {(c.author_id === user.id || isProducer) && (
                      <button
                        onClick={() => deleteComment(c.id)}
                        className="p-1 rounded text-[#85858B] hover:text-[#E5484D] hover:bg-[#E5484D]/10 cursor-pointer transition-colors"
                        title="Delete comment"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-[#EDEDED] leading-relaxed">{c.body}</div>

                <div className="flex items-center gap-1.5">
                  {canEdit && c.status === 'open' && (
                    <button
                      onClick={async () => {
                        await api(`/api/comments/${c.id}`, { method: 'PATCH', body: { status: 'addressed' } });
                        loadComments(selectedVersionId);
                      }}
                      className="h-6 px-2 rounded-md btn-secondary text-[#E5A93B] text-[11px] cursor-pointer"
                    >
                      Mark addressed
                    </button>
                  )}
                  {isProducer && c.status !== 'resolved' && (
                    <button
                      onClick={async () => {
                        await api(`/api/comments/${c.id}`, { method: 'PATCH', body: { status: 'resolved' } });
                        playTone('tick');
                        loadComments(selectedVersionId);
                      }}
                      className="h-6 px-2 rounded-md btn-secondary text-[#4CC38A] text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" strokeWidth={1.5} /> Resolve
                    </button>
                  )}
                  {isProducer && c.status === 'resolved' && (
                    <button
                      onClick={async () => {
                        await api(`/api/comments/${c.id}`, { method: 'PATCH', body: { status: 'reopened' } });
                        loadComments(selectedVersionId);
                      }}
                      className="h-6 px-2 rounded-md btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" strokeWidth={1.5} /> Reopen
                    </button>
                  )}
                </div>

                {c.replies.length > 0 && (
                  <div className="pl-3 border-l border-[rgba(237,237,237,0.10)] space-y-1">
                    {c.replies.map((r) => (
                      <div key={r.id} className="text-[11px]">
                        <span className="font-medium text-[#EDEDED]">{r.author_name || 'User'}: </span>
                        <span className="text-[#A1A1A6]">{r.body}</span>
                      </div>
                    ))}
                  </div>
                )}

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
                  placeholder="Write a reply..."
                  className="w-full h-7 px-2.5 rounded-md bg-[#0F0F10] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.22)]"
                />
              </div>
            ))}
            {filteredComments.length === 0 && (
              <div className="text-center py-8 text-[12px] text-[#85858B]">No comments on this version yet</div>
            )}
          </div>

          {/* Comment Composer */}
          {activeVersion && (
            <form onSubmit={submitComment} className="pt-2.5 border-t border-[rgba(237,237,237,0.08)] space-y-2 shrink-0">
              <div className="grid grid-cols-3 gap-1.5">
                <Select
                  value={commentType}
                  onChange={(v) => setCommentType(v as 'timestamp' | 'range' | 'general')}
                  size="sm"
                  menuDirection="up"
                  options={[
                    { value: 'timestamp', label: `@ ${formatShortTime(currentTime)}` },
                    ...(hasRange
                      ? [
                          {
                            value: 'range',
                            label: `Range ${formatShortTime(orderedRange ? orderedRange[0] : (rangeStart ?? currentTime))}–${formatShortTime(orderedRange ? orderedRange[1] : (rangeEnd ?? currentTime))}`,
                          },
                        ]
                      : []),
                    { value: 'general', label: 'General' },
                  ]}
                />
                <Select
                  value={category}
                  onChange={setCategory}
                  size="sm"
                  menuDirection="up"
                  options={['pacing', 'audio', 'graphics', 'camera', 'clip_idea', 'color', 'caption', 'general'].map((cat) => ({
                    value: cat,
                    label: prettyStatus(cat),
                  }))}
                />
                <Select
                  value={priority}
                  onChange={setPriority}
                  size="sm"
                  menuDirection="up"
                  options={[
                    { value: 'low', label: 'Low' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'high', label: 'High' },
                    { value: 'critical', label: 'Critical' },
                  ]}
                />
              </div>

              {draftShapes.length > 0 && (
                <div className="flex items-center justify-between text-[11px] text-[#E5484D]">
                  <span className="inline-flex items-center gap-1"><Pen className="w-3 h-3" strokeWidth={1.5} /> Drawing ready</span>
                  <button type="button" onClick={() => setDraftShapes([])} className="text-[#85858B] hover:text-[#EDEDED] cursor-pointer">Clear</button>
                </div>
              )}

              <div className="flex gap-1.5">
                <textarea
                  ref={commentInputRef}
                  rows={2}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  onFocus={() => videoRef.current?.pause()}
                  placeholder="Write feedback..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[12px] text-[#EDEDED] placeholder:text-[#606066] resize-none focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
                <button type="submit" className="px-3.5 rounded-lg btn-primary inline-flex items-center justify-center cursor-pointer">
                  <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Film,
  Image as ImageIcon,
  Layers,
  Music,
  Pause,
  Play,
  Plus,
  Save,
  Scissors,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { Select } from './Select';
import { api, formatTimecode, prettyStatus } from '../lib/api';
import { playTone } from '../lib/sound';

interface CaptionCue {
  id: string;
  start_seconds: number;
  end_seconds: number;
  text: string;
}

interface OverlayItem {
  id: string;
  mediaAssetId: string;
  fileName: string;
  mimeType: string;
  start: number;
  end: number;
  layout: 'pip_top' | 'pip_bottom' | 'fullscreen';
}

interface MusicTrack {
  mediaAssetId: string;
  fileName: string;
  volume: number;
  startOffset: number;
}

interface HookSegment {
  enabled: boolean;
  start: number;
  end: number;
  text: string;
}

interface StoryBeat {
  id: string;
  start: number;
  end: number;
  role: 'setup' | 'core' | 'payoff';
  text: string;
  enabled: boolean;
}

interface Props {
  clipId: string;
  isProducer: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const HIGHLIGHT_COLORS = [
  { label: 'Gold', value: '#FACC15' },
  { label: 'Sky', value: '#38BDF8' },
  { label: 'Emerald', value: '#34D399' },
  { label: 'Rose', value: '#FB7185' },
  { label: 'White', value: '#FFFFFF' },
];

export function ClipTimelineEditor({ clipId, isProducer, onClose, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'media' | 'music' | null>(null);
  const [err, setErr] = useState('');

  const [clip, setClip] = useState<Record<string, unknown> | null>(null);
  const [transcriptSegs, setTranscriptSegs] = useState<Array<Record<string, unknown>>>([]);
  const [episodeMedia, setEpisodeMedia] = useState<Array<Record<string, unknown>>>([]);
  const [sourceDuration, setSourceDuration] = useState(60);

  // Core clip fields
  const [title, setTitle] = useState('');
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(25);
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [framingMode, setFramingMode] = useState('auto');
  const [cropX, setCropX] = useState(50);
  const [logoPosition, setLogoPosition] = useState('top_right');

  // Hook-first cold open track + Multi-segment Smart Jump-Cut beats
  const [hookSeg, setHookSeg] = useState<HookSegment>({ enabled: false, start: 0, end: 3, text: '' });
  const [beats, setBeats] = useState<StoryBeat[]>([]);
  const [allEpisodeSegs, setAllEpisodeSegs] = useState<Array<Record<string, unknown>>>([]);
  const [captionsDirty, setCaptionsDirty] = useState(false);

  // Captions track
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<'karaoke_pop' | 'clean_box' | 'minimal'>('karaoke_pop');
  const [captionPos, setCaptionPos] = useState<'bottom' | 'middle' | 'top'>('bottom');
  const [captionFontSize, setCaptionFontSize] = useState(56);
  const [captionColor, setCaptionColor] = useState('#FACC15');
  const [cues, setCues] = useState<CaptionCue[]>([]);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);

  // B-Roll Media Overlay track
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);

  // Music / Audio track
  const [musicTrack, setMusicTrack] = useState<MusicTrack | null>(null);

  // Player & UI controls
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [previewMode, setPreviewMode] = useState<'rendered' | 'source'>('rendered');
  const [inspectorTab, setInspectorTab] = useState<'hook' | 'captions' | 'media' | 'music'>('hook');

  async function loadClip() {
    setLoading(true);
    setErr('');
    try {
      const res = await api<{
        clip: Record<string, unknown>;
        transcriptSegments: Array<Record<string, unknown>>;
        allTranscriptSegments: Array<Record<string, unknown>>;
        episodeMedia: Array<Record<string, unknown>>;
        sourceAsset: { duration_seconds?: number } | null;
      }>(`/api/clips/${clipId}`);

      const c = res.clip;
      setClip(c);
      setTitle(String(c.suggested_title || ''));
      const s0 = Number(c.start_seconds || 0);
      const s1 = Number(c.end_seconds || 20);
      setStartSec(s0);
      setEndSec(s1);
      setAspectRatio(String(c.aspect_ratio || '9:16'));
      setFramingMode(String(c.framing_mode || 'auto'));
      setSourceDuration(Number(res.sourceAsset?.duration_seconds || Math.max(60, s1 + 10)));
      setEpisodeMedia(res.episodeMedia || []);
      const segs = res.transcriptSegments?.length ? res.transcriptSegments : res.allTranscriptSegments || [];
      setTranscriptSegs(segs);
      setAllEpisodeSegs(res.allTranscriptSegments || segs);

      const tl = (c.timeline_config as Record<string, unknown>) || {};
      const sb = (c.scoring_breakdown as Record<string, unknown>) || {};
      setCropX(Number(tl.cropX ?? 50));
      setLogoPosition(String(tl.logoPosition || 'top_right'));
      setCaptionsEnabled(tl.captionsEnabled !== false && !sb.noSpeechDetected);

      // Hydrate multi-segment jump-cut beats if present, else default to single beat [s0..s1]
      if (Array.isArray(tl.segments) && tl.segments.length > 0) {
        setBeats(
          (tl.segments as Array<Record<string, unknown>>).map((b, i) => ({
            id: String(b.id || `beat-${i + 1}`),
            start: Number(b.start || s0),
            end: Number(b.end || s1),
            role: (b.role as StoryBeat['role']) || (i === 0 ? 'setup' : 'core'),
            text: String(b.text || ''),
            enabled: b.enabled !== false,
          }))
        );
      } else {
        setBeats([{ id: 'beat-1', start: s0, end: s1, role: 'core', text: '', enabled: true }]);
      }

      const cs = (tl.captionStyle as Record<string, unknown>) || {};
      setCaptionStyle((cs.style as 'karaoke_pop' | 'clean_box' | 'minimal') || 'karaoke_pop');
      setCaptionPos((cs.position as 'bottom' | 'middle' | 'top') || 'bottom');
      setCaptionFontSize(Number(cs.fontSize || 56));
      setCaptionColor(String(cs.highlightColor || '#FACC15'));

      const hs = (tl.hookSegment || sb.hookSegment) as Partial<HookSegment> | null;
      if (hs && hs.end && hs.end > (hs.start || 0)) {
        setHookSeg({
          enabled: hs.enabled !== false,
          start: Number(hs.start || 0),
          end: Number(hs.end || 3),
          text: String(hs.text || ''),
        });
      } else {
        setHookSeg({ enabled: false, start: s0, end: Math.min(s1, s0 + 3.2), text: '' });
      }

      if (Array.isArray(tl.overlays)) {
        setOverlays(tl.overlays as OverlayItem[]);
      }
      if (tl.musicTrack && typeof tl.musicTrack === 'object') {
        setMusicTrack(tl.musicTrack as MusicTrack);
      }

      // Hydrate caption cues from edited_captions OR real transcript segments inside clip range!
      const edited = (c.edited_captions as Array<{ start_seconds: number; end_seconds: number; text: string }>) || [];
      if (edited.length > 0) {
        setCues(
          edited.map((ec, i) => {
            const relStart = ec.start_seconds >= s0 - 0.5 && s0 > 5 ? Math.max(0, ec.start_seconds - s0) : Math.max(0, ec.start_seconds);
            const relEnd = ec.end_seconds >= s0 - 0.5 && s0 > 5 ? Math.max(relStart + 0.3, ec.end_seconds - s0) : Math.max(relStart + 0.3, ec.end_seconds);
            return {
              id: `cue-${i}-${Date.now()}`,
              start_seconds: Number(relStart.toFixed(2)),
              end_seconds: Number(relEnd.toFixed(2)),
              text: String(ec.text || ''),
            };
          })
        );
      } else if (res.transcriptSegments && res.transcriptSegments.length > 0) {
        setCues(
          res.transcriptSegments.map((seg, i) => ({
            id: `seg-${i}`,
            start_seconds: Number(Math.max(0, Number(seg.start_seconds) - s0).toFixed(2)),
            end_seconds: Number(Math.max(0.3, Math.min(s1 - s0, Number(seg.end_seconds) - s0)).toFixed(2)),
            text: String(seg.text || ''),
          }))
        );
      } else {
        setCues([]);
      }

      setPreviewMode(c.rendered_media_asset_id ? 'rendered' : 'source');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to load clip editor');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadClip();
  }, [clipId]);

  const hookDuration = hookSeg.enabled ? Math.max(0, hookSeg.end - hookSeg.start) : 0;
  const enabledBeats = beats.filter((b) => b.enabled && b.end > b.start + 0.3);
  const mainDuration =
    enabledBeats.length > 0
      ? enabledBeats.reduce((sum, b) => sum + Math.max(0.3, b.end - b.start), 0)
      : Math.max(1, endSec - startSec);
  const totalDuration = Number((hookDuration + mainDuration).toFixed(2));

  // Keyboard shortcut: Space to play/pause
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }

  function seekTo(sec: number) {
    const clamped = Math.max(0, Math.min(totalDuration, sec));
    setCurrentTime(clamped);
    const v = videoRef.current;
    if (!v) return;
    if (previewMode === 'source') {
      const srcT = clamped < hookDuration ? hookSeg.start + clamped : startSec + (clamped - hookDuration);
      v.currentTime = Math.max(0, Math.min(sourceDuration, srcT));
    } else {
      v.currentTime = clamped;
    }
  }

  function handleTimelineClick(e: React.MouseEvent<HTMLDivElement>) {
    const rect = timelineRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(pct * totalDuration);
  }

  // Determine live active caption & active B-roll overlay for instant preview!
  const activeCaption = useMemo(() => {
    if (!captionsEnabled) return '';
    if (hookSeg.enabled && currentTime < hookDuration) {
      return hookSeg.text;
    }
    const relMain = currentTime - hookDuration;
    const match = cues.find((c) => relMain >= c.start_seconds && relMain <= c.end_seconds);
    return match?.text || '';
  }, [captionsEnabled, hookSeg, hookDuration, currentTime, cues]);

  const activeOverlay = useMemo(
    () => overlays.find((o) => currentTime >= o.start && currentTime <= o.end) || null,
    [overlays, currentTime]
  );

  async function uploadAndAttachAsset(file: File, kind: 'media' | 'music') {
    if (!clip) return;
    setUploading(kind);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('episode_id', String(clip.episode_id));
      fd.append('asset_role', kind === 'music' ? 'audio' : 'graphics');
      fd.append('file', file);
      const up = await api<{ asset: Record<string, unknown> }>('/api/media/upload', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      const a = up.asset;
      setEpisodeMedia((prev) => [a, ...prev]);

      if (kind === 'music') {
        setMusicTrack({
          mediaAssetId: String(a.id),
          fileName: String(a.file_name),
          volume: 0.15,
          startOffset: 0,
        });
      } else {
        const s = Number(Math.min(Math.max(0, currentTime), Math.max(0, totalDuration - 1)).toFixed(1));
        const e = Number(Math.min(totalDuration, s + 3.5).toFixed(1));
        const newOv: OverlayItem = {
          id: `ov-${Date.now()}`,
          mediaAssetId: String(a.id),
          fileName: String(a.file_name),
          mimeType: String(a.mime_type || file.type || 'image/png'),
          start: s,
          end: e,
          layout: 'pip_top',
        };
        setOverlays((prev) => [...prev, newOv]);
        setSelectedOverlayId(newOv.id);
      }
      playTone('success');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Upload failed');
    } finally {
      setUploading(null);
    }
  }

  function addExistingMediaToTimeline(asset: Record<string, unknown>) {
    const mime = String(asset.mime_type || '');
    if (mime.startsWith('audio/') || asset.asset_role === 'audio') {
      setMusicTrack({
        mediaAssetId: String(asset.id),
        fileName: String(asset.file_name),
        volume: 0.15,
        startOffset: 0,
      });
      setInspectorTab('music');
      playTone('tick');
      return;
    }
    const s = Number(Math.min(Math.max(0, currentTime), Math.max(0, totalDuration - 1)).toFixed(1));
    const e = Number(Math.min(totalDuration, s + 3.5).toFixed(1));
    const newOv: OverlayItem = {
      id: `ov-${Date.now()}`,
      mediaAssetId: String(asset.id),
      fileName: String(asset.file_name),
      mimeType: mime || 'image/png',
      start: s,
      end: e,
      layout: 'pip_top',
    };
    setOverlays((prev) => [...prev, newOv]);
    setSelectedOverlayId(newOv.id);
    playTone('tick');
  }

  function addNewCue() {
    const rel = Number(Math.max(0, currentTime - hookDuration).toFixed(1));
    const cue: CaptionCue = {
      id: `cue-${Date.now()}`,
      start_seconds: rel,
      end_seconds: Number(Math.min(mainDuration, rel + 2.5).toFixed(1)),
      text: 'New caption text',
    };
    setCues((prev) => [...prev, cue].sort((a, b) => a.start_seconds - b.start_seconds));
    setSelectedCueId(cue.id);
    setCaptionsEnabled(true);
  }

  async function handleSave(rerender: boolean) {
    if (!clip) return;
    setSaving(true);
    setErr('');
    try {
      const timelineConfig = {
        version: 2,
        cropX,
        logoPosition,
        hookSegment: hookSeg.enabled ? hookSeg : { ...hookSeg, enabled: false },
        segments: beats.length > 0 ? beats : [{ id: 'beat-1', start: Number(startSec), end: Number(endSec), role: 'core', text: '', enabled: true }],
        captionsEnabled,
        captionStyle: {
          style: captionStyle,
          position: captionPos,
          fontSize: captionFontSize,
          highlightColor: captionColor,
        },
        overlays,
        musicTrack,
      };

      await api(`/api/clips/${clipId}`, {
        method: 'PATCH',
        body: {
          suggested_title: title.trim() || 'Untitled Clip',
          suggested_hook: hookSeg.enabled ? hookSeg.text : cues[0]?.text || String(clip.suggested_hook || ''),
          start_seconds: Number(startSec),
          end_seconds: Number(endSec),
          aspect_ratio: aspectRatio,
          framing_mode: framingMode,
          timeline_config: timelineConfig,
          edited_captions: cues.map((c) => ({
            start_seconds: Number(c.start_seconds),
            end_seconds: Number(c.end_seconds),
            text: c.text,
          })),
        },
      });

      if (rerender) {
        await api(`/api/clips/${clipId}/render`, { method: 'POST' });
      }
      playTone('success');
      onSaved(rerender ? 'Timeline saved & clip queued to render!' : 'Clip timeline saved.');
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!clip?.rendered_version_id) return;
    await api(`/api/clips/${clipId}/decision`, { method: 'POST', body: { decision: 'approved' } });
    playTone('milestone');
    onSaved('Clip approved for publishing!');
    onClose();
  }

  if (loading || !clip) {
    return (
      <div className="fixed inset-0 bg-[#070A12] z-50 flex items-center justify-center text-xs text-slate-400">
        {err || 'Loading Clip Studio Editor...'}
      </div>
    );
  }

  const videoSrc =
    previewMode === 'rendered' && clip.rendered_media_asset_id
      ? `/api/media/${clip.rendered_media_asset_id}/stream`
      : clip.source_media_asset_id
        ? `/api/media/${clip.source_media_asset_id}/stream`
        : null;

  const sb = (clip.scoring_breakdown as Record<string, unknown>) || {};
  const audioAssets = episodeMedia.filter((m) => String(m.mime_type || '').startsWith('audio/') || m.asset_role === 'audio');
  const visualAssets = episodeMedia.filter(
    (m) =>
      String(m.mime_type || '').startsWith('image/') ||
      (String(m.mime_type || '').startsWith('video/') && m.id !== clip.rendered_media_asset_id)
  );
  const clipSentences = transcriptSegs.filter(
    (s) => Number(s.end_seconds) >= startSec - 0.5 && Number(s.start_seconds) <= endSec + 0.5
  );

  return (
    <div className="fixed inset-0 bg-[#070A12] z-50 flex flex-col text-slate-100 select-none">
      {/* Top Studio Header Bar */}
      <header className="h-14 shrink-0 px-4 bg-[#0B111E] border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <span className="h-4 w-px bg-white/10" />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="bg-transparent border border-transparent hover:border-white/10 focus:border-sky-400/60 focus:bg-[#080C15] rounded-lg px-2.5 py-1 font-display font-bold text-sm text-white min-w-[200px] max-w-[360px] focus:outline-none truncate"
          />
          <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/30 text-amber-300 font-mono-tc text-[11px] font-bold shrink-0">
            Score {String(clip.quality_score || 0)}/99
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Select
            value={aspectRatio}
            onChange={setAspectRatio}
            size="sm"
            className="w-32"
            options={[
              { value: '9:16', label: '9:16 Vertical' },
              { value: '1:1', label: '1:1 Square' },
              { value: '16:9', label: '16:9 Wide' },
            ]}
          />
          <Select
            value={framingMode}
            onChange={setFramingMode}
            size="sm"
            className="w-40"
            options={[
              { value: 'auto', label: 'Auto Face Track' },
              { value: 'active_speaker', label: 'Speaker 9:16 Crop' },
              { value: 'split_2up', label: '2-Speaker Split' },
              { value: 'panel_safe', label: 'Group Panel Safe' },
              { value: 'manual_crop', label: 'Manual Crop' },
            ]}
          />
          <button
            disabled={saving}
            onClick={() => handleSave(false)}
            className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save
          </button>
          <button
            disabled={saving}
            onClick={() => handleSave(true)}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-sky-400 hover:opacity-95 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Wand2 className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Render Clip'}
          </button>
          {isProducer && Boolean(clip.rendered_version_id) && clip.status !== 'approved' && (
            <button
              onClick={handleApprove}
              className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Approve
            </button>
          )}
        </div>
      </header>

      {err && (
        <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-200 flex items-center justify-between">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Middle Studio Workspace: Live Preview Monitor + Right Inspector */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Video Monitor Stage */}
        <div className="lg:col-span-7 flex flex-col items-center justify-center p-4 bg-[#070A12] relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2.5 text-[11px]">
            {Boolean(clip.rendered_media_asset_id) && (
              <div className="flex rounded-lg bg-[#0F172A] border border-white/10 p-0.5">
                <button
                  onClick={() => setPreviewMode('rendered')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${previewMode === 'rendered' ? 'bg-sky-500/20 text-sky-300 font-medium' : 'text-slate-400'}`}
                >
                  Rendered Output
                </button>
                <button
                  onClick={() => setPreviewMode('source')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${previewMode === 'source' ? 'bg-sky-500/20 text-sky-300 font-medium' : 'text-slate-400'}`}
                >
                  Source Footage
                </button>
              </div>
            )}
            <button
              onClick={() => setShowSafeZones((s) => !s)}
              className={`px-2.5 py-1 rounded-lg border cursor-pointer flex items-center gap-1 ${
                showSafeZones ? 'bg-sky-500/15 border-sky-400/40 text-sky-300' : 'bg-[#0F172A] border-white/10 text-slate-400'
              }`}
            >
              <Eye className="w-3 h-3" /> Safe Zones
            </button>
            {Boolean(sb.wpm) && (
              <span className="px-2 py-1 rounded-lg bg-[#0F172A] border border-white/[0.07] text-slate-400 font-mono-tc">
                {String(sb.wpm)} WPM · {prettyStatus(framingMode)}
              </span>
            )}
          </div>

          {/* Aspect-Ratio Preview Canvas */}
          <div
            className={`relative rounded-2xl overflow-hidden bg-black border border-white/12 shadow-2xl flex items-center justify-center ${
              aspectRatio === '9:16'
                ? 'h-[calc(100%-74px)] max-h-[460px] aspect-[9/16]'
                : aspectRatio === '1:1'
                  ? 'h-[calc(100%-74px)] max-h-[420px] aspect-square'
                  : 'w-full max-w-[560px] aspect-video'
            }`}
          >
            {videoSrc ? (
              <video
                ref={videoRef}
                src={videoSrc}
                muted={muted}
                playsInline
                onTimeUpdate={(e) => {
                  const rawT = e.currentTarget.currentTime;
                  if (previewMode === 'source') {
                    setCurrentTime(Math.max(0, Math.min(totalDuration, hookDuration + (rawT - startSec))));
                  } else {
                    setCurrentTime(rawT);
                  }
                }}
                onEnded={() => setPlaying(false)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="text-xs text-slate-500 p-4 text-center">Click Render Clip to build preview</div>
            )}

            {/* Live Cold-Open Hook Indicator */}
            {hookSeg.enabled && currentTime < hookDuration && (
              <div className="absolute top-3 left-3 px-2 py-0.5 rounded bg-amber-400 text-[#070A12] font-bold text-[10px] tracking-wide uppercase shadow">
                Cold-Open Hook
              </div>
            )}

            {/* Live B-Roll Overlay Preview — ONLY draw live HTML overlay on unburned Source Footage to prevent doubling! */}
            {previewMode === 'source' && activeOverlay && (
              <div
                className={`pointer-events-none absolute overflow-hidden border border-emerald-400/70 shadow-xl bg-black/90 flex items-center justify-center ${
                  activeOverlay.layout === 'fullscreen'
                    ? 'inset-0'
                    : activeOverlay.layout === 'pip_bottom'
                      ? 'left-[8%] right-[8%] top-[52%] aspect-video rounded-xl'
                      : 'left-[8%] right-[8%] top-[10%] aspect-video rounded-xl'
                }`}
              >
                {activeOverlay.mimeType.startsWith('image/') ? (
                  <img
                    src={`/api/media/${activeOverlay.mediaAssetId}/stream`}
                    alt={activeOverlay.fileName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-[11px] text-emerald-300 font-medium px-3 text-center">
                    <Film className="w-5 h-5 mx-auto mb-1" />
                    B-Roll: {activeOverlay.fileName}
                  </div>
                )}
              </div>
            )}

            {/* Live Interactive Caption Preview — ONLY drawn over raw Source Footage! Rendered Output already has real burned-in captions (fixes double captions!) */}
            {previewMode === 'source' && captionsEnabled && activeCaption && (
              <div
                className={`pointer-events-none absolute inset-x-3 flex justify-center text-center ${
                  captionPos === 'top' ? 'top-[13%]' : captionPos === 'middle' ? 'top-1/2 -translate-y-1/2' : 'bottom-[19%]'
                }`}
              >
                <span
                  className={`px-2.5 py-1 rounded-lg font-extrabold leading-tight tracking-tight max-w-[92%] ${
                    captionStyle === 'clean_box'
                      ? 'bg-[#080C15]/85 text-white'
                      : captionStyle === 'minimal'
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] font-semibold'
                        : 'uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,1)]'
                  }`}
                  style={{
                    color: captionStyle === 'karaoke_pop' ? captionColor : '#FFFFFF',
                    fontSize: `${Math.max(12, Math.round(captionFontSize * 0.27))}px`,
                  }}
                >
                  {activeCaption}
                </span>
              </div>
            )}

            {/* TikTok / Reels / Shorts Safe Zone Overlay */}
            {showSafeZones && aspectRatio === '9:16' && (
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute inset-x-3 top-[11%] bottom-[21%] border border-dashed border-sky-400/30 rounded-lg" />
                <div className="absolute right-1.5 bottom-[24%] w-7 h-28 rounded-full border border-dashed border-white/15" />
              </div>
            )}
          </div>

          {/* Transport Bar */}
          <div className="mt-2.5 flex items-center gap-3 text-xs">
            <button onClick={() => seekTo(currentTime - 1)} className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-slate-300 cursor-pointer" title="-1s">
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={togglePlay}
              className="w-8 h-8 rounded-full bg-sky-400 hover:bg-sky-300 text-[#070A12] flex items-center justify-center cursor-pointer"
              title="Play / Pause (Space)"
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button onClick={() => seekTo(currentTime + 1)} className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-slate-300 cursor-pointer" title="+1s">
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-tc text-slate-300">
              {formatTimecode(currentTime)} <span className="text-slate-600">/</span> {formatTimecode(totalDuration)}
            </span>
            <button onClick={() => setMuted((m) => !m)} className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-slate-300 cursor-pointer">
              {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Right Inspector Panel (4 Clean Tabs) */}
        <div className="lg:col-span-5 bg-[#0B111E] border-l border-white/[0.08] flex flex-col min-h-0">
          <div className="grid grid-cols-4 border-b border-white/[0.07] shrink-0 text-xs">
            {[
              { id: 'hook', label: 'Hook & Trim', icon: Scissors },
              { id: 'captions', label: 'Captions', icon: Type },
              { id: 'media', label: 'B-Roll', icon: ImageIcon },
              { id: 'music', label: 'Music', icon: Music },
            ].map((t) => {
              const Icon = t.icon;
              const active = inspectorTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setInspectorTab(t.id as typeof inspectorTab)}
                  className={`py-3 px-2 flex items-center justify-center gap-1.5 font-medium border-b-2 transition cursor-pointer ${
                    active
                      ? 'border-sky-400 text-sky-300 bg-sky-500/10'
                      : 'border-transparent text-slate-400 hover:text-white hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* TAB 1: HOOK & TRIM */}
            {inspectorTab === 'hook' && (
              <>
                {Boolean(clip.rationale) && (
                  <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-400/25 text-[11px] text-violet-200 leading-relaxed">
                    <div className="font-semibold text-violet-300 mb-0.5 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> AI Retention Psychology
                    </div>
                    {String(clip.rationale)}
                  </div>
                )}

                {/* Cold-Open Hook Tease Control */}
                <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-white">Cold-Open Hook Tease (0:00)</div>
                      <div className="text-[11px] text-slate-400">Put the punchiest line from the middle at the start to stop the scroll</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hookSeg.enabled}
                      onClick={() => setHookSeg((h) => ({ ...h, enabled: !h.enabled }))}
                      className={`w-10 h-5 rounded-full p-0.5 transition flex items-center cursor-pointer shrink-0 ${
                        hookSeg.enabled ? 'bg-amber-400 justify-end' : 'bg-white/10 justify-start'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full ${hookSeg.enabled ? 'bg-[#070A12]' : 'bg-slate-400'}`} />
                    </button>
                  </div>

                  {hookSeg.enabled && (
                    <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Hook Start (sec)</label>
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            value={hookSeg.start}
                            onChange={(e) => setHookSeg({ ...hookSeg, start: Math.max(0, Number(e.target.value)) })}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 font-mono-tc"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-400 mb-1">Hook End (sec)</label>
                          <input
                            type="number"
                            step="0.1"
                            min={0.5}
                            value={hookSeg.end}
                            onChange={(e) => setHookSeg({ ...hookSeg, end: Math.max(hookSeg.start + 0.5, Number(e.target.value)) })}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 font-mono-tc"
                          />
                        </div>
                      </div>
                      <input
                        value={hookSeg.text}
                        onChange={(e) => setHookSeg({ ...hookSeg, text: e.target.value })}
                        placeholder="Hook caption text..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10"
                      />
                    </div>
                  )}

                  {clipSentences.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Pick any spoken line as 0:00 Hook</div>
                      <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                        {clipSentences.map((s, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setHookSeg({
                                enabled: true,
                                start: Number(Number(s.start_seconds).toFixed(2)),
                                end: Number(Math.min(Number(s.end_seconds), Number(s.start_seconds) + 4.5).toFixed(2)),
                                text: String(s.text || ''),
                              })
                            }
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#080C15] hover:bg-amber-400/15 border border-white/[0.05] hover:border-amber-400/40 text-[11px] text-slate-300 hover:text-amber-100 cursor-pointer transition line-clamp-2"
                          >
                            <span className="font-mono-tc text-amber-400 mr-1.5">{Number(s.start_seconds).toFixed(1)}s</span>
                            {String(s.text)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Smart Jump-Cut Story Beats (Skip filler / combine separate moments!) */}
                <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-white">Story Beats ({enabledBeats.length})</span>
                      <div className="text-[11px] text-slate-400">Stitch separate moments & skip slow filler ({totalDuration.toFixed(1)}s total)</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const lastEnd = beats[beats.length - 1]?.end ?? endSec;
                        const ns = Number(Math.min(sourceDuration - 2, lastEnd + 2).toFixed(1));
                        const ne = Number(Math.min(sourceDuration, ns + 6).toFixed(1));
                        setBeats((prev) => [
                          ...prev,
                          { id: `beat-${Date.now()}`, start: ns, end: ne, role: 'core', text: '', enabled: true },
                        ]);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3 h-3" /> Add Cut
                    </button>
                  </div>

                  <div className="space-y-2">
                    {beats.map((b, bi) => (
                      <div
                        key={b.id}
                        className={`p-2.5 rounded-xl border space-y-2 ${
                          b.enabled ? 'bg-[#080C15] border-white/[0.08]' : 'bg-[#080C15]/50 border-white/[0.04] opacity-55'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setBeats((prev) => prev.map((x) => (x.id === b.id ? { ...x, enabled: !x.enabled } : x)))
                              }
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase cursor-pointer ${
                                b.enabled ? 'bg-sky-500/20 text-sky-300' : 'bg-white/5 text-slate-500'
                              }`}
                            >
                              Beat {bi + 1} · {b.role}
                            </button>
                            <span className="font-mono-tc text-[10px] text-slate-400">{Math.max(0, b.end - b.start).toFixed(1)}s</span>
                          </div>
                          {beats.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setBeats((prev) => prev.filter((x) => x.id !== b.id))}
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                              title="Remove cut"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">Start (sec)</label>
                            <input
                              type="number"
                              step="0.1"
                              min={0}
                              value={b.start}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value));
                                setBeats((prev) => prev.map((x) => (x.id === b.id ? { ...x, start: val } : x)));
                                if (bi === 0) setStartSec(val);
                              }}
                              className="w-full px-2 py-1 rounded bg-[#0B111E] border border-white/10 font-mono-tc"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">End (sec)</label>
                            <input
                              type="number"
                              step="0.1"
                              min={0.5}
                              value={b.end}
                              onChange={(e) => {
                                const val = Math.max(b.start + 0.5, Number(e.target.value));
                                setBeats((prev) => prev.map((x) => (x.id === b.id ? { ...x, end: val } : x)));
                                if (bi === beats.length - 1) setEndSec(val);
                              }}
                              className="w-full px-2 py-1 rounded bg-[#0B111E] border border-white/10 font-mono-tc"
                            />
                          </div>
                        </div>
                        {b.text && <div className="text-[11px] text-slate-400 line-clamp-2">{b.text}</div>}
                      </div>
                    ))}
                  </div>

                  {allEpisodeSegs.length > 0 && (
                    <details className="pt-1">
                      <summary className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer">
                        + Grab another spoken moment from this episode
                      </summary>
                      <div className="mt-2 max-h-32 overflow-y-auto space-y-1 pr-1">
                        {allEpisodeSegs.map((s, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setBeats((prev) => [
                                ...prev,
                                {
                                  id: `beat-${Date.now()}-${idx}`,
                                  start: Number(Number(s.start_seconds).toFixed(2)),
                                  end: Number(Number(s.end_seconds).toFixed(2)),
                                  role: 'core',
                                  text: String(s.text || ''),
                                  enabled: true,
                                },
                              ]);
                              playTone('tick');
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#080C15] hover:bg-sky-500/15 border border-white/[0.05] text-[11px] text-slate-300 cursor-pointer line-clamp-2"
                          >
                            <span className="font-mono-tc text-sky-400 mr-1.5">{Number(s.start_seconds).toFixed(1)}s</span>
                            {String(s.text)}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </div>

                {/* Framing & Logo */}
                <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-3">
                  {framingMode === 'manual_crop' && (
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>Horizontal Pan Position</span>
                        <span className="font-mono-tc text-white">{cropX}%</span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={85}
                        value={cropX}
                        onChange={(e) => setCropX(Number(e.target.value))}
                        className="w-full accent-sky-400"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1.5">Bang On Watermark Logo</label>
                    <Select
                      value={logoPosition}
                      onChange={setLogoPosition}
                      className="w-full"
                      options={[
                        { value: 'top_right', label: 'Top Right' },
                        { value: 'top_left', label: 'Top Left' },
                        { value: 'bottom_right', label: 'Bottom Right' },
                        { value: 'none', label: 'No Logo' },
                      ]}
                    />
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: CAPTIONS */}
            {inspectorTab === 'captions' && (
              <>
                {previewMode === 'rendered' && captionsDirty && (
                  <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center justify-between gap-2 text-[11px] text-sky-200">
                    <span>Click Render Clip to burn your edited captions, or preview live on Source Footage.</span>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('source')}
                      className="px-2 py-1 rounded-lg bg-sky-400 text-[#070A12] font-semibold shrink-0 cursor-pointer"
                    >
                      Live Preview
                    </button>
                  </div>
                )}
                <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-white">Burn Animated Captions</div>
                      <div className="text-[11px] text-slate-400">Word-level synced social subtitles</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={captionsEnabled}
                      onClick={() => {
                        setCaptionsEnabled((v) => !v);
                        setCaptionsDirty(true);
                      }}
                      className={`w-10 h-5 rounded-full p-0.5 transition flex items-center cursor-pointer ${
                        captionsEnabled ? 'bg-violet-400 justify-end' : 'bg-white/10 justify-start'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full ${captionsEnabled ? 'bg-[#070A12]' : 'bg-slate-400'}`} />
                    </button>
                  </div>

                  {captionsEnabled && (
                    <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: 'karaoke_pop', label: 'Bold Pop' },
                          { id: 'clean_box', label: 'Dark Box' },
                          { id: 'minimal', label: 'Minimal' },
                        ].map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setCaptionStyle(st.id as typeof captionStyle)}
                            className={`py-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                              captionStyle === st.id
                                ? 'bg-violet-500/20 border-violet-400 text-violet-200'
                                : 'bg-[#080C15] border-white/10 text-slate-400 hover:text-white'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(['top', 'middle', 'bottom'] as const).map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => setCaptionPos(pos)}
                            className={`py-1.5 rounded-lg border text-[11px] capitalize cursor-pointer ${
                              captionPos === pos
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-[#080C15] border-white/10 text-slate-400'
                            }`}
                          >
                            {pos}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">Highlight Color</span>
                        <div className="flex items-center gap-1.5">
                          {HIGHLIGHT_COLORS.map((col) => (
                            <button
                              key={col.value}
                              type="button"
                              onClick={() => setCaptionColor(col.value)}
                              className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                                captionColor === col.value ? 'border-white scale-110' : 'border-transparent'
                              }`}
                              style={{ backgroundColor: col.value }}
                              title={col.label}
                            />
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                          <span>Font Size</span>
                          <span className="font-mono-tc text-white">{captionFontSize}px</span>
                        </div>
                        <input
                          type="range"
                          min={38}
                          max={76}
                          value={captionFontSize}
                          onChange={(e) => setCaptionFontSize(Number(e.target.value))}
                          className="w-full accent-violet-400"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Editable Caption Cues */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Caption Cues ({cues.length})</span>
                    <button
                      type="button"
                      onClick={addNewCue}
                      className="px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Cue
                    </button>
                  </div>

                  {cues.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[#0F172A] border border-white/[0.06] text-center text-[11px] text-slate-500">
                      No caption cues yet. Click <strong>Add Cue</strong> to type custom captions on the timeline.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {cues.map((cue) => (
                        <div
                          key={cue.id}
                          onClick={() => {
                            setSelectedCueId(cue.id);
                            seekTo(hookDuration + cue.start_seconds);
                          }}
                          className={`p-2.5 rounded-xl border space-y-2 cursor-pointer transition ${
                            selectedCueId === cue.id
                              ? 'bg-violet-500/10 border-violet-400/50'
                              : 'bg-[#0F172A] border-white/[0.06] hover:border-white/15'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-mono-tc text-[10px]">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                value={cue.start_seconds}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  setCues((prev) =>
                                    prev.map((x) => (x.id === cue.id ? { ...x, start_seconds: Number(e.target.value) } : x))
                                  )
                                }
                                className="w-14 px-1.5 py-0.5 rounded bg-[#080C15] border border-white/10"
                              />
                              <span className="text-slate-500">→</span>
                              <input
                                type="number"
                                step="0.1"
                                min={0.1}
                                value={cue.end_seconds}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  setCues((prev) =>
                                    prev.map((x) => (x.id === cue.id ? { ...x, end_seconds: Number(e.target.value) } : x))
                                  )
                                }
                                className="w-14 px-1.5 py-0.5 rounded bg-[#080C15] border border-white/10"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCues((prev) => prev.filter((x) => x.id !== cue.id));
                              }}
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          <input
                            value={cue.text}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setCues((prev) => prev.map((x) => (x.id === cue.id ? { ...x, text: e.target.value } : x)))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 text-xs text-white"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 3: B-ROLL & CUSTOM MEDIA OVERLAYS */}
            {inspectorTab === 'media' && (
              <>
                <label className="block border-2 border-dashed border-white/15 hover:border-emerald-400/60 rounded-xl p-5 text-center cursor-pointer bg-[#0F172A]/60 transition">
                  <input
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    disabled={uploading === 'media'}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadAndAttachAsset(f, 'media');
                      e.target.value = '';
                    }}
                  />
                  <Upload className="w-5 h-5 mx-auto text-emerald-400 mb-1.5" />
                  <div className="font-medium text-white">
                    {uploading === 'media' ? 'Uploading media...' : 'Upload Image, Graphic or B-Roll Video'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Adds directly to your B-Roll timeline at the playhead</div>
                </label>

                {overlays.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-white">On Timeline ({overlays.length})</div>
                    {overlays.map((ov) => (
                      <div
                        key={ov.id}
                        className={`p-3 rounded-xl border space-y-2.5 ${
                          selectedOverlayId === ov.id ? 'bg-emerald-500/10 border-emerald-400/50' : 'bg-[#0F172A] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-white truncate">{ov.fileName}</span>
                          <button
                            type="button"
                            onClick={() => setOverlays((prev) => prev.filter((x) => x.id !== ov.id))}
                            className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-0.5">Start (s)</label>
                            <input
                              type="number"
                              step="0.1"
                              min={0}
                              value={ov.start}
                              onChange={(e) =>
                                setOverlays((prev) => prev.map((x) => (x.id === ov.id ? { ...x, start: Number(e.target.value) } : x)))
                              }
                              className="w-full px-2 py-1 rounded bg-[#080C15] border border-white/10 font-mono-tc"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-0.5">End (s)</label>
                            <input
                              type="number"
                              step="0.1"
                              min={0.2}
                              value={ov.end}
                              onChange={(e) =>
                                setOverlays((prev) => prev.map((x) => (x.id === ov.id ? { ...x, end: Number(e.target.value) } : x)))
                              }
                              className="w-full px-2 py-1 rounded bg-[#080C15] border border-white/10 font-mono-tc"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-400 mb-0.5">Layout</label>
                            <Select
                              value={ov.layout}
                              size="sm"
                              onChange={(v) =>
                                setOverlays((prev) =>
                                  prev.map((x) => (x.id === ov.id ? { ...x, layout: v as OverlayItem['layout'] } : x))
                                )
                              }
                              options={[
                                { value: 'pip_top', label: 'Top Card' },
                                { value: 'pip_bottom', label: 'Lower Card' },
                                { value: 'fullscreen', label: 'Full Cutaway' },
                              ]}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {visualAssets.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] text-slate-400">Or insert from Episode Media</div>
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {visualAssets.map((a) => (
                        <button
                          key={String(a.id)}
                          type="button"
                          onClick={() => addExistingMediaToTimeline(a)}
                          className="w-full px-3 py-2 rounded-lg bg-[#0F172A] hover:bg-emerald-500/15 border border-white/[0.06] flex items-center justify-between text-left cursor-pointer"
                        >
                          <span className="truncate text-slate-200">{String(a.file_name)}</span>
                          <span className="text-[10px] text-emerald-400 font-medium shrink-0 ml-2">+ Add</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* TAB 4: BACKGROUND MUSIC & AUDIO */}
            {inspectorTab === 'music' && (
              <>
                <label className="block border-2 border-dashed border-white/15 hover:border-rose-400/60 rounded-xl p-5 text-center cursor-pointer bg-[#0F172A]/60 transition">
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    disabled={uploading === 'music'}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadAndAttachAsset(f, 'music');
                      e.target.value = '';
                    }}
                  />
                  <Music className="w-5 h-5 mx-auto text-rose-400 mb-1.5" />
                  <div className="font-medium text-white">
                    {uploading === 'music' ? 'Uploading audio...' : 'Upload Background Music or Beat (MP3 / WAV)'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Mixed cleanly beneath dialogue when rendering</div>
                </label>

                {musicTrack && (
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-400/30 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Music className="w-4 h-4 text-rose-400 shrink-0" />
                        <span className="font-semibold text-white truncate">{musicTrack.fileName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMusicTrack(null)}
                        className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                        title="Remove music"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Music Volume (under speech)</span>
                        <span className="font-mono-tc">{Math.round(musicTrack.volume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={60}
                        value={Math.round(musicTrack.volume * 100)}
                        onChange={(e) => setMusicTrack({ ...musicTrack, volume: Number(e.target.value) / 100 })}
                        className="w-full accent-rose-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Track Start Offset (sec)</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={musicTrack.startOffset}
                        onChange={(e) => setMusicTrack({ ...musicTrack, startOffset: Math.max(0, Number(e.target.value)) })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 font-mono-tc"
                      />
                    </div>
                  </div>
                )}

                {audioAssets.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] text-slate-400">Or pick from Episode Audio</div>
                    {audioAssets.map((a) => (
                      <button
                        key={String(a.id)}
                        type="button"
                        onClick={() => addExistingMediaToTimeline(a)}
                        className="w-full px-3 py-2 rounded-lg bg-[#0F172A] hover:bg-rose-500/15 border border-white/[0.06] flex items-center justify-between text-left cursor-pointer"
                      >
                        <span className="truncate text-slate-200">{String(a.file_name)}</span>
                        <span className="text-[10px] text-rose-300 font-medium shrink-0 ml-2">Use Track</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Interactive Multi-Track Timeline */}
      <div className="h-52 shrink-0 bg-[#0B111E] border-t border-white/[0.08] flex flex-col">
        <div className="flex flex-1 min-h-0">
          {/* Track Labels Column */}
          <div className="w-36 shrink-0 border-r border-white/[0.07] bg-[#080C15] flex flex-col text-[11px]">
            <div className="h-7 px-3 flex items-center text-[10px] font-mono-tc text-slate-500 border-b border-white/[0.06]">
              TIMELINE
            </div>
            <button onClick={() => setInspectorTab('hook')} className="h-10 px-3 flex items-center gap-2 text-sky-300 border-b border-white/[0.05] hover:bg-white/[0.03] cursor-pointer">
              <Film className="w-3.5 h-3.5" /> Video & Hook
            </button>
            <button onClick={() => setInspectorTab('captions')} className="h-10 px-3 flex items-center gap-2 text-violet-300 border-b border-white/[0.05] hover:bg-white/[0.03] cursor-pointer">
              <Type className="w-3.5 h-3.5" /> Captions
            </button>
            <button onClick={() => setInspectorTab('media')} className="h-10 px-3 flex items-center gap-2 text-emerald-300 border-b border-white/[0.05] hover:bg-white/[0.03] cursor-pointer">
              <Layers className="w-3.5 h-3.5" /> B-Roll
            </button>
            <button onClick={() => setInspectorTab('music')} className="h-10 px-3 flex items-center gap-2 text-rose-300 hover:bg-white/[0.03] cursor-pointer">
              <Music className="w-3.5 h-3.5" /> Music
            </button>
          </div>

          {/* Scrubbable Multi-Track Canvas */}
          <div ref={timelineRef} onClick={handleTimelineClick} className="flex-1 relative overflow-hidden cursor-crosshair">
            {/* Time Ruler */}
            <div className="h-7 border-b border-white/[0.06] bg-[#090E1A] flex items-center justify-between px-2 font-mono-tc text-[10px] text-slate-500">
              {Array.from({ length: 7 }).map((_, i) => (
                <span key={i}>{formatTimecode((totalDuration / 6) * i)}</span>
              ))}
            </div>

            {/* Track 1: Cold-Open Hook + Stitched Story Beats */}
            <div className="h-10 border-b border-white/[0.05] relative flex items-center px-1 gap-1">
              {hookSeg.enabled && hookDuration > 0 && (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectorTab('hook');
                    seekTo(0);
                  }}
                  style={{ width: `${(hookDuration / totalDuration) * 100}%` }}
                  className="h-7 rounded-md bg-amber-400/25 border border-amber-400/70 px-2 flex items-center text-[10px] font-semibold text-amber-200 truncate cursor-pointer"
                  title={`Cold-Open Hook (${hookDuration.toFixed(1)}s)`}
                >
                  HOOK {hookDuration.toFixed(1)}s
                </div>
              )}
              {(enabledBeats.length > 0 ? enabledBeats : [{ id: 'single', start: startSec, end: endSec, role: 'core' as const, text: '', enabled: true }]).map((b, bi) => {
                const bd = Math.max(0.3, b.end - b.start);
                return (
                  <div
                    key={b.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setInspectorTab('hook');
                    }}
                    style={{ width: `${(bd / totalDuration) * 100}%` }}
                    className="h-7 rounded-md bg-sky-500/20 border border-sky-400/50 px-2 flex items-center justify-between text-[10px] font-medium text-sky-200 truncate cursor-pointer"
                    title={`Beat ${bi + 1} (${b.start.toFixed(1)}s → ${b.end.toFixed(1)}s)`}
                  >
                    <span className="truncate">
                      {enabledBeats.length > 1 ? `Cut ${bi + 1}` : 'Main Video'} ({b.start.toFixed(1)}s→{b.end.toFixed(1)}s)
                    </span>
                    <span className="font-mono-tc text-sky-300/80 ml-1">{bd.toFixed(1)}s</span>
                  </div>
                );
              })}
            </div>

            {/* Track 2: Captions */}
            <div className="h-10 border-b border-white/[0.05] relative">
              {captionsEnabled ? (
                cues.map((cue) => {
                  const leftPct = ((hookDuration + cue.start_seconds) / totalDuration) * 100;
                  const widthPct = Math.max(2, ((cue.end_seconds - cue.start_seconds) / totalDuration) * 100);
                  return (
                    <button
                      key={cue.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCueId(cue.id);
                        setInspectorTab('captions');
                        seekTo(hookDuration + cue.start_seconds);
                      }}
                      style={{ left: `${Math.min(98, leftPct)}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                      className={`absolute top-1.5 h-7 rounded-md px-1.5 text-[10px] truncate text-left border cursor-pointer ${
                        selectedCueId === cue.id
                          ? 'bg-violet-500/40 border-violet-300 text-white'
                          : 'bg-violet-500/20 border-violet-400/40 text-violet-200 hover:bg-violet-500/30'
                      }`}
                      title={cue.text}
                    >
                      {cue.text}
                    </button>
                  );
                })
              ) : (
                <div className="h-full flex items-center px-3 text-[10px] text-slate-600">Captions muted — toggle ON in Captions tab</div>
              )}
            </div>

            {/* Track 3: B-Roll Overlays */}
            <div className="h-10 border-b border-white/[0.05] relative">
              {overlays.length === 0 ? (
                <div className="h-full flex items-center px-3 text-[10px] text-slate-600">
                  Add custom images or B-roll video clips from the B-Roll tab
                </div>
              ) : (
                overlays.map((ov) => {
                  const leftPct = (ov.start / totalDuration) * 100;
                  const widthPct = Math.max(3, ((ov.end - ov.start) / totalDuration) * 100);
                  return (
                    <button
                      key={ov.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedOverlayId(ov.id);
                        setInspectorTab('media');
                        seekTo(ov.start);
                      }}
                      style={{ left: `${Math.min(97, leftPct)}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                      className="absolute top-1.5 h-7 rounded-md px-2 bg-emerald-500/25 border border-emerald-400/60 text-[10px] text-emerald-100 truncate text-left cursor-pointer"
                    >
                      {ov.fileName}
                    </button>
                  );
                })
              )}
            </div>

            {/* Track 4: Background Music */}
            <div className="h-10 relative flex items-center px-1">
              {musicTrack ? (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectorTab('music');
                  }}
                  className="w-full h-7 rounded-md bg-rose-500/20 border border-rose-400/50 px-2.5 flex items-center justify-between text-[10px] text-rose-200 cursor-pointer"
                >
                  <span className="truncate">♪ {musicTrack.fileName}</span>
                  <span className="font-mono-tc">{Math.round(musicTrack.volume * 100)}% vol</span>
                </div>
              ) : (
                <div className="px-2 text-[10px] text-slate-600">Add background music or beat in the Music tab</div>
              )}
            </div>

            {/* Live Vertical Playhead Needle */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)] z-20"
              style={{ left: `${Math.min(100, (currentTime / Math.max(0.1, totalDuration)) * 100)}%` }}
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-sky-400 rotate-45 -mt-1" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

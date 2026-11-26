import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Layers,
  Magnet,
  Maximize2,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  StepBack,
  StepForward,
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Select } from './Select';
import { api, formatShortTime, prettyStatus } from '../lib/api';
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

interface EditorSnapshot {
  hookSeg: HookSegment;
  beats: StoryBeat[];
  cues: CaptionCue[];
  overlays: OverlayItem[];
  musicTrack: MusicTrack | null;
}

type Selection =
  | { kind: 'hook' }
  | { kind: 'beat'; id: string }
  | { kind: 'cue'; id: string }
  | { kind: 'overlay'; id: string }
  | { kind: 'music' }
  | null;

interface DragAction {
  type:
    | 'scrub'
    | 'trim-hook-l'
    | 'trim-hook-r'
    | 'trim-beat-l'
    | 'trim-beat-r'
    | 'move-cue'
    | 'trim-cue-l'
    | 'trim-cue-r'
    | 'move-overlay'
    | 'trim-overlay-l'
    | 'trim-overlay-r';
  id?: string;
  pointerId: number;
  startClientX: number;
  origStart: number;
  origEnd: number;
  snapshotTaken: boolean;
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

function fmtTC(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = Math.floor(s / 60);
  const whole = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function fmtRulerTick(sec: number): string {
  const s = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  if (Math.abs(r - Math.round(r)) < 0.05) {
    return `${String(m).padStart(2, '0')}:${String(Math.round(r)).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
}

/** Map transcript segments onto sequential stitched beat output times (0..mainDuration) so captions align cleanly! */
function mapTranscriptToOutputCues(
  segs: Array<Record<string, unknown>>,
  activeBeats: StoryBeat[],
  fallbackStart: number,
  fallbackEnd: number
): CaptionCue[] {
  const effectiveBeats =
    activeBeats.length > 0
      ? activeBeats
      : [{ id: 'beat-1', start: fallbackStart, end: fallbackEnd, role: 'core' as const, text: '', enabled: true }];

  const out: CaptionCue[] = [];
  let cursor = 0;

  for (const b of effectiveBeats) {
    const bDur = Math.max(0.3, b.end - b.start);
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const ss = Number(seg.start_seconds);
      const se = Number(seg.end_seconds);
      const txt = String(seg.text || '').trim();
      if (!txt) continue;
      const overlapStart = Math.max(b.start, ss);
      const overlapEnd = Math.min(b.end, se);
      if (overlapEnd - overlapStart < 0.18) continue;

      const outStart = Number((cursor + (overlapStart - b.start)).toFixed(2));
      const outEnd = Number(Math.max(outStart + 0.25, cursor + (overlapEnd - b.start)).toFixed(2));
      out.push({
        id: `cue-${b.id}-${i}`,
        start_seconds: outStart,
        end_seconds: outEnd,
        text: txt,
      });
    }
    cursor += bDur;
  }

  // Prevent visual overlap between adjacent cues
  out.sort((a, b) => a.start_seconds - b.start_seconds);
  for (let i = 1; i < out.length; i++) {
    if (out[i].start_seconds < out[i - 1].end_seconds) {
      out[i].start_seconds = Number(out[i - 1].end_seconds.toFixed(2));
      if (out[i].end_seconds <= out[i].start_seconds + 0.2) {
        out[i].end_seconds = Number((out[i].start_seconds + 0.25).toFixed(2));
      }
    }
  }
  return out;
}

export function ClipTimelineEditor({ clipId, isProducer, onClose, onSaved }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'media' | 'music' | null>(null);
  const [err, setErr] = useState('');

  const [clip, setClip] = useState<Record<string, unknown> | null>(null);
  const [transcriptSegs, setTranscriptSegs] = useState<Array<Record<string, unknown>>>([]);
  const [allEpisodeSegs, setAllEpisodeSegs] = useState<Array<Record<string, unknown>>>([]);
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

  // Timeline tracks state
  const [hookSeg, setHookSeg] = useState<HookSegment>({ enabled: false, start: 0, end: 3, text: '' });
  const [beats, setBeats] = useState<StoryBeat[]>([]);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<'karaoke_pop' | 'clean_box' | 'minimal'>('karaoke_pop');
  const [captionPos, setCaptionPos] = useState<'bottom' | 'middle' | 'top'>('bottom');
  const [captionFontSize, setCaptionFontSize] = useState(56);
  const [captionColor, setCaptionColor] = useState('#FACC15');
  const [cues, setCues] = useState<CaptionCue[]>([]);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [musicTrack, setMusicTrack] = useState<MusicTrack | null>(null);
  const [captionsDirty, setCaptionsDirty] = useState(false);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);

  // Selection & Inspector
  const [selection, setSelection] = useState<Selection>(null);
  const [inspectorTab, setInspectorTab] = useState<'edit' | 'captions' | 'media' | 'music'>('edit');
  const [transcriptQuery, setTranscriptQuery] = useState('');

  // Player & NLE Timeline UI state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragAction | null>(null);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState('1');
  const [currentTime, setCurrentTime] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [previewMode, setPreviewMode] = useState<'rendered' | 'source'>('rendered');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [pxPerSec, setPxPerSec] = useState(32);
  const [viewportWidth, setViewportWidth] = useState(900);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);

  const takeSnapshot = useCallback((): EditorSnapshot => ({
    hookSeg: { ...hookSeg },
    beats: beats.map((b) => ({ ...b })),
    cues: cues.map((c) => ({ ...c })),
    overlays: overlays.map((o) => ({ ...o })),
    musicTrack: musicTrack ? { ...musicTrack } : null,
  }), [hookSeg, beats, cues, overlays, musicTrack]);

  const pushUndo = useCallback(() => {
    const snap = takeSnapshot();
    setUndoStack((prev) => [...prev.slice(-29), snap]);
    setRedoStack([]);
  }, [takeSnapshot]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-29), takeSnapshot()]);
      setHookSeg(last.hookSeg);
      setBeats(last.beats);
      setCues(last.cues);
      setOverlays(last.overlays);
      setMusicTrack(last.musicTrack);
      playTone('tick');
      return prev.slice(0, -1);
    });
  }, [takeSnapshot]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-29), takeSnapshot()]);
      setHookSeg(next.hookSeg);
      setBeats(next.beats);
      setCues(next.cues);
      setOverlays(next.overlays);
      setMusicTrack(next.musicTrack);
      playTone('tick');
      return prev.slice(0, -1);
    });
  }, [takeSnapshot]);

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

      let hydratedBeats: StoryBeat[];
      if (Array.isArray(tl.segments) && tl.segments.length > 0) {
        hydratedBeats = (tl.segments as Array<Record<string, unknown>>).map((b, i) => ({
          id: String(b.id || `beat-${i + 1}`),
          start: Number(Number(b.start ?? s0).toFixed(2)),
          end: Number(Number(b.end ?? s1).toFixed(2)),
          role: (b.role as StoryBeat['role']) || (i === 0 ? 'setup' : 'core'),
          text: String(b.text || ''),
          enabled: b.enabled !== false,
        }));
      } else {
        hydratedBeats = [{ id: 'beat-1', start: s0, end: s1, role: 'core', text: '', enabled: true }];
      }
      setBeats(hydratedBeats);
      setSelection(hydratedBeats[0] ? { kind: 'beat', id: hydratedBeats[0].id } : null);

      const cs = (tl.captionStyle as Record<string, unknown>) || {};
      setCaptionStyle((cs.style as 'karaoke_pop' | 'clean_box' | 'minimal') || 'karaoke_pop');
      setCaptionPos((cs.position as 'bottom' | 'middle' | 'top') || 'bottom');
      setCaptionFontSize(Number(cs.fontSize || 56));
      setCaptionColor(String(cs.highlightColor || '#FACC15'));

      const hs = (tl.hookSegment || sb.hookSegment) as Partial<HookSegment> | null;
      const hydratedHook: HookSegment =
        hs && hs.end && hs.end > (hs.start || 0)
          ? {
              enabled: hs.enabled !== false,
              start: Number(Number(hs.start || 0).toFixed(2)),
              end: Number(Number(hs.end || 3).toFixed(2)),
              text: String(hs.text || ''),
            }
          : { enabled: false, start: s0, end: Math.min(s1, s0 + 3.2), text: '' };
      setHookSeg(hydratedHook);

      if (Array.isArray(tl.overlays)) {
        setOverlays(tl.overlays as OverlayItem[]);
      }
      if (tl.musicTrack && typeof tl.musicTrack === 'object') {
        setMusicTrack(tl.musicTrack as MusicTrack);
      }

      const activeBeats = hydratedBeats.filter((b) => b.enabled && b.end > b.start + 0.3);
      const mainDurCalc = activeBeats.reduce((sum, b) => sum + (b.end - b.start), 0) || Math.max(1, s1 - s0);

      // Hydrate caption cues mapped strictly to stitched output times (fixes overlapping/overflowing caption bars!)
      const edited = (c.edited_captions as Array<{ start_seconds: number; end_seconds: number; text: string }>) || [];
      if (edited.length > 0) {
        const mapped = edited.map((ec, i) => {
          const rs = ec.start_seconds >= s0 - 0.5 && s0 > 5 ? Math.max(0, ec.start_seconds - s0) : Math.max(0, ec.start_seconds);
          const re = ec.end_seconds >= s0 - 0.5 && s0 > 5 ? Math.max(rs + 0.3, ec.end_seconds - s0) : Math.max(rs + 0.3, ec.end_seconds);
          return {
            id: `cue-${i}-${Date.now()}`,
            start_seconds: Number(Math.min(mainDurCalc, rs).toFixed(2)),
            end_seconds: Number(Math.min(mainDurCalc, Math.max(rs + 0.25, re)).toFixed(2)),
            text: String(ec.text || ''),
          };
        });
        setCues(mapped);
      } else if (segs.length > 0) {
        setCues(mapTranscriptToOutputCues(segs, activeBeats, s0, s1));
      } else {
        setCues([]);
      }

      setPreviewMode(c.rendered_media_asset_id ? 'rendered' : 'source');
      setUndoStack([]);
      setRedoStack([]);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Failed to load clip editor');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadClip();
  }, [clipId]);

  // Measure timeline viewport for clean Fit-to-Screen scaling
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 100) setViewportWidth(entry.contentRect.width);
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [loading]);

  // Compute exact sequential stitched output timeline spans: [HOOK?] + [Beat 1, Beat 2, ...]
  const hookDuration = hookSeg.enabled ? Math.max(0, Number((hookSeg.end - hookSeg.start).toFixed(2))) : 0;
  const enabledBeats = useMemo(
    () => beats.filter((b) => b.enabled && b.end > b.start + 0.25),
    [beats]
  );

  const beatSpans = useMemo(() => {
    const list =
      enabledBeats.length > 0
        ? enabledBeats
        : [{ id: 'single', start: startSec, end: endSec, role: 'core' as const, text: '', enabled: true }];
    let cursor = hookDuration;
    return list.map((b, idx) => {
      const dur = Math.max(0.3, Number((b.end - b.start).toFixed(2)));
      const outStart = Number(cursor.toFixed(2));
      const outEnd = Number((cursor + dur).toFixed(2));
      const prevBeat = idx > 0 ? list[idx - 1] : null;
      const gapFromPrev = prevBeat ? Math.max(0, Number((b.start - prevBeat.end).toFixed(1))) : 0;
      cursor = outEnd;
      return { beat: b, index: idx, dur, outStart, outEnd, gapFromPrev };
    });
  }, [enabledBeats, hookDuration, startSec, endSec]);

  const mainDuration = useMemo(() => {
    if (beatSpans.length === 0) return Math.max(1, endSec - startSec);
    return Math.max(0.5, Number((beatSpans[beatSpans.length - 1].outEnd - hookDuration).toFixed(2)));
  }, [beatSpans, hookDuration, startSec, endSec]);

  const totalDuration = Math.max(1, Number((hookDuration + mainDuration).toFixed(2)));

  // Auto-fit zoom cleanly on initial clip load
  const fitTimelineToView = useCallback(() => {
    const usable = Math.max(360, viewportWidth - 48);
    const ideal = Math.max(14, Math.min(90, usable / Math.max(2, totalDuration)));
    setPxPerSec(Math.round(ideal));
  }, [viewportWidth, totalDuration]);

  const didAutoFitRef = useRef(false);
  useEffect(() => {
    if (!loading && !didAutoFitRef.current && totalDuration > 0 && viewportWidth > 200) {
      fitTimelineToView();
      didAutoFitRef.current = true;
    }
  }, [loading, totalDuration, viewportWidth, fitTimelineToView]);

  // Decode real audio waveform peaks for the rendered clip asynchronously (best-effort, non-blocking!)
  useEffect(() => {
    if (!clip?.rendered_media_asset_id) {
      setWaveformPeaks([]);
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    fetch(`/api/media/${clip.rendered_media_asset_id}/stream`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then(async (buf) => {
        if (!buf || cancelled || buf.byteLength > 28 * 1024 * 1024) return;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const actx = new AudioCtx();
        try {
          const decoded = await actx.decodeAudioData(buf.slice(0));
          const ch = decoded.getChannelData(0);
          const buckets = 220;
          const step = Math.max(1, Math.floor(ch.length / buckets));
          const peaks: number[] = [];
          let maxP = 0.01;
          for (let i = 0; i < buckets; i++) {
            let sumSq = 0;
            const startIdx = i * step;
            const endIdx = Math.min(ch.length, startIdx + step);
            for (let j = startIdx; j < endIdx; j += 4) {
              sumSq += ch[j] * ch[j];
            }
            const rms = Math.sqrt(sumSq / Math.max(1, (endIdx - startIdx) / 4));
            peaks.push(rms);
            if (rms > maxP) maxP = rms;
          }
          if (!cancelled) {
            setWaveformPeaks(peaks.map((p) => Math.max(0.08, Math.min(1, p / maxP))));
          }
        } finally {
          actx.close().catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [clip?.rendered_media_asset_id]);

  // Map output timeline time <-> source footage time accurately across every stitched beat!
  const outputToSourceTime = useCallback(
    (outT: number): number => {
      if (hookSeg.enabled && hookDuration > 0 && outT < hookDuration) {
        return Math.max(0, Math.min(sourceDuration, hookSeg.start + outT));
      }
      for (const sp of beatSpans) {
        if (outT <= sp.outEnd + 0.01) {
          return Math.max(0, Math.min(sourceDuration, sp.beat.start + Math.max(0, outT - sp.outStart)));
        }
      }
      const last = beatSpans[beatSpans.length - 1];
      return last ? Math.min(sourceDuration, last.beat.end) : startSec;
    },
    [hookSeg, hookDuration, beatSpans, sourceDuration, startSec]
  );

  const sourceToOutputTime = useCallback(
    (srcT: number): number => {
      for (const sp of beatSpans) {
        if (srcT >= sp.beat.start - 0.05 && srcT <= sp.beat.end + 0.05) {
          return Number(Math.max(sp.outStart, Math.min(sp.outEnd, sp.outStart + (srcT - sp.beat.start))).toFixed(2));
        }
      }
      return currentTime;
    },
    [beatSpans, currentTime]
  );

  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(totalDuration, Number(sec.toFixed(2))));
      setCurrentTime(clamped);
      const v = videoRef.current;
      if (!v) return;
      const target = previewMode === 'source' ? outputToSourceTime(clamped) : clamped;
      if (Math.abs(v.currentTime - target) > 0.02) {
        try {
          v.currentTime = target;
        } catch {
          // ignore if video metadata not loaded yet
        }
      }
    },
    [totalDuration, previewMode, outputToSourceTime]
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (currentTime >= totalDuration - 0.1) seekTo(0);
      v.playbackRate = Number(playbackRate) || 1;
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }, [currentTime, totalDuration, seekTo, playbackRate]);

  // Snap points for magnetic scrubbing & trimming
  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, totalDuration]);
    if (hookDuration > 0) pts.add(hookDuration);
    for (const sp of beatSpans) {
      pts.add(sp.outStart);
      pts.add(sp.outEnd);
    }
    for (const c of cues) {
      pts.add(hookDuration + c.start_seconds);
      pts.add(hookDuration + c.end_seconds);
    }
    for (const ov of overlays) {
      pts.add(ov.start);
      pts.add(ov.end);
    }
    return Array.from(pts);
  }, [totalDuration, hookDuration, beatSpans, cues, overlays]);

  const applySnap = useCallback(
    (sec: number, excludeSec?: number) => {
      if (!snapEnabled) return sec;
      const thresholdSec = 9 / Math.max(10, pxPerSec);
      let best = sec;
      let bestDist = thresholdSec;
      for (const p of snapPoints) {
        if (excludeSec !== undefined && Math.abs(p - excludeSec) < 0.01) continue;
        const d = Math.abs(p - sec);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      return best;
    },
    [snapEnabled, pxPerSec, snapPoints]
  );

  // Convert pointer clientX -> exact timeline seconds (accounting for horizontal scroll!)
  const clientXToSeconds = useCallback(
    (clientX: number): number => {
      const area = trackAreaRef.current;
      if (!area) return 0;
      const rect = area.getBoundingClientRect();
      const xPx = clientX - rect.left;
      return Math.max(0, Math.min(totalDuration, xPx / Math.max(8, pxPerSec)));
    },
    [pxPerSec, totalDuration]
  );

  // Split beat right at the blue playhead (`S` key or Scissors button!)
  const splitAtPlayhead = useCallback(() => {
    const targetSpan = beatSpans.find(
      (sp) => currentTime > sp.outStart + 0.4 && currentTime < sp.outEnd - 0.4
    );
    if (!targetSpan) {
      setErr('Move the blue playhead inside a video beat (at least 0.4s from its edges) to split it.');
      return;
    }
    pushUndo();
    const splitSrc = Number((targetSpan.beat.start + (currentTime - targetSpan.outStart)).toFixed(2));
    const newId = `beat-${Date.now()}`;
    setBeats((prev) => {
      const out: StoryBeat[] = [];
      for (const b of prev) {
        if (b.id === targetSpan.beat.id) {
          out.push({ ...b, end: splitSrc });
          out.push({
            id: newId,
            start: splitSrc,
            end: b.end,
            role: 'core',
            text: '',
            enabled: true,
          });
        } else {
          out.push(b);
        }
      }
      return out;
    });
    setSelection({ kind: 'beat', id: newId });
    setInspectorTab('edit');
    setErr('');
    playTone('tick');
  }, [beatSpans, currentTime, pushUndo]);

  // Delete currently selected timeline item
  const deleteSelected = useCallback(() => {
    if (!selection) return;
    if (selection.kind === 'hook') {
      pushUndo();
      setHookSeg((h) => ({ ...h, enabled: false }));
      setSelection(null);
      playTone('tick');
    } else if (selection.kind === 'beat') {
      if (beats.length <= 1) {
        setErr('A clip needs at least 1 video beat.');
        return;
      }
      pushUndo();
      setBeats((prev) => prev.filter((b) => b.id !== selection.id));
      setSelection(null);
      playTone('tick');
    } else if (selection.kind === 'cue') {
      pushUndo();
      setCues((prev) => prev.filter((c) => c.id !== selection.id));
      setCaptionsDirty(true);
      setSelection(null);
      playTone('tick');
    } else if (selection.kind === 'overlay') {
      pushUndo();
      setOverlays((prev) => prev.filter((o) => o.id !== selection.id));
      setSelection(null);
      playTone('tick');
    } else if (selection.kind === 'music') {
      pushUndo();
      setMusicTrack(null);
      setSelection(null);
      playTone('tick');
    }
  }, [selection, beats.length, pushUndo]);

  // Global NLE pointer drag lifecycle (smooth 60fps playhead scrubbing + clip/caption/overlay trimming!)
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const act = dragRef.current;
      if (!act) return;

      if (act.type === 'scrub') {
        const rawSec = clientXToSeconds(e.clientX);
        const snapped = applySnap(rawSec);
        seekTo(snapped);
        return;
      }

      const deltaSec = (e.clientX - act.startClientX) / Math.max(8, pxPerSec);
      if (Math.abs(deltaSec) < 0.02) return;

      if (!act.snapshotTaken) {
        pushUndo();
        act.snapshotTaken = true;
      }

      if (act.type === 'trim-hook-l') {
        const ns = Number(Math.max(0, Math.min(act.origEnd - 0.5, act.origStart + deltaSec)).toFixed(2));
        setHookSeg((h) => ({ ...h, start: ns }));
      } else if (act.type === 'trim-hook-r') {
        const ne = Number(Math.max(act.origStart + 0.5, Math.min(sourceDuration, act.origStart + 8.0, act.origEnd + deltaSec)).toFixed(2));
        setHookSeg((h) => ({ ...h, end: ne }));
      } else if (act.type === 'trim-beat-l' && act.id) {
        const ns = Number(Math.max(0, Math.min(act.origEnd - 0.4, act.origStart + deltaSec)).toFixed(2));
        setBeats((prev) => prev.map((b) => (b.id === act.id ? { ...b, start: ns } : b)));
      } else if (act.type === 'trim-beat-r' && act.id) {
        const ne = Number(Math.max(act.origStart + 0.4, Math.min(sourceDuration, act.origEnd + deltaSec)).toFixed(2));
        setBeats((prev) => prev.map((b) => (b.id === act.id ? { ...b, end: ne } : b)));
      } else if (act.type === 'move-cue' && act.id) {
        const dur = act.origEnd - act.origStart;
        const ns = Number(Math.max(0, Math.min(mainDuration - dur, act.origStart + deltaSec)).toFixed(2));
        setCues((prev) => prev.map((c) => (c.id === act.id ? { ...c, start_seconds: ns, end_seconds: Number((ns + dur).toFixed(2)) } : c)));
        setCaptionsDirty(true);
      } else if (act.type === 'trim-cue-l' && act.id) {
        const ns = Number(Math.max(0, Math.min(act.origEnd - 0.25, act.origStart + deltaSec)).toFixed(2));
        setCues((prev) => prev.map((c) => (c.id === act.id ? { ...c, start_seconds: ns } : c)));
        setCaptionsDirty(true);
      } else if (act.type === 'trim-cue-r' && act.id) {
        const ne = Number(Math.max(act.origStart + 0.25, Math.min(mainDuration, act.origEnd + deltaSec)).toFixed(2));
        setCues((prev) => prev.map((c) => (c.id === act.id ? { ...c, end_seconds: ne } : c)));
        setCaptionsDirty(true);
      } else if (act.type === 'move-overlay' && act.id) {
        const dur = act.origEnd - act.origStart;
        const rawNs = Math.max(0, Math.min(totalDuration - dur, act.origStart + deltaSec));
        const ns = Number(applySnap(rawNs).toFixed(2));
        setOverlays((prev) => prev.map((o) => (o.id === act.id ? { ...o, start: ns, end: Number(Math.min(totalDuration, ns + dur).toFixed(2)) } : o)));
      } else if (act.type === 'trim-overlay-l' && act.id) {
        const ns = Number(Math.max(0, Math.min(act.origEnd - 0.3, act.origStart + deltaSec)).toFixed(2));
        setOverlays((prev) => prev.map((o) => (o.id === act.id ? { ...o, start: ns } : o)));
      } else if (act.type === 'trim-overlay-r' && act.id) {
        const ne = Number(Math.max(act.origStart + 0.3, Math.min(totalDuration, act.origEnd + deltaSec)).toFixed(2));
        setOverlays((prev) => prev.map((o) => (o.id === act.id ? { ...o, end: ne } : o)));
      }
    };

    const onPointerUp = () => {
      if (!dragRef.current) return;
      const wasScrub = dragRef.current.type === 'scrub';
      dragRef.current = null;
      if (wasScrub) setIsScrubbing(false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [clientXToSeconds, applySnap, seekTo, pxPerSec, pushUndo, sourceDuration, mainDuration, totalDuration]);

  // Pro NLE Keyboard Shortcuts (Space, ArrowLeft/Right, S=Split, Delete/Backspace, Cmd/Ctrl+Z)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        videoRef.current?.pause();
        setPlaying(false);
        seekTo(currentTime - (e.shiftKey ? 1 : 0.04));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        videoRef.current?.pause();
        setPlaying(false);
        seekTo(currentTime + (e.shiftKey ? 1 : 0.04));
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        splitAtPlayhead();
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, onClose, seekTo, currentTime, handleUndo, handleRedo, splitAtPlayhead, deleteSelected]);

  // Smooth auto-scroll during playback when playhead nears the right viewport edge
  useEffect(() => {
    if (!playing || isScrubbing) return;
    const wrap = scrollWrapRef.current;
    if (!wrap) return;
    const phX = currentTime * pxPerSec;
    if (phX > wrap.scrollLeft + wrap.clientWidth - 60 || phX < wrap.scrollLeft) {
      wrap.scrollLeft = Math.max(0, phX - wrap.clientWidth * 0.25);
    }
  }, [currentTime, playing, isScrubbing, pxPerSec]);

  function startScrub(e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    videoRef.current?.pause();
    setPlaying(false);
    setIsScrubbing(true);
    dragRef.current = {
      type: 'scrub',
      pointerId: e.pointerId,
      startClientX: e.clientX,
      origStart: 0,
      origEnd: 0,
      snapshotTaken: false,
    };
    const rawSec = clientXToSeconds(e.clientX);
    seekTo(applySnap(rawSec));
  }

  function startItemDrag(
    e: React.PointerEvent,
    type: Exclude<DragAction['type'], 'scrub'>,
    origStart: number,
    origEnd: number,
    id?: string
  ) {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      type,
      id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      origStart,
      origEnd,
      snapshotTaken: false,
    };
  }

  // Live preview caption & overlay (ONLY drawn on Raw Source mode — never doubled on Rendered Output!)
  const activeCaption = useMemo(() => {
    if (!captionsEnabled) return '';
    if (hookSeg.enabled && currentTime < hookDuration) return hookSeg.text;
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
      pushUndo();

      if (kind === 'music') {
        setMusicTrack({
          mediaAssetId: String(a.id),
          fileName: String(a.file_name),
          volume: 0.15,
          startOffset: 0,
        });
        setSelection({ kind: 'music' });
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
        setSelection({ kind: 'overlay', id: newOv.id });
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
    pushUndo();
    if (mime.startsWith('audio/') || asset.asset_role === 'audio') {
      setMusicTrack({
        mediaAssetId: String(asset.id),
        fileName: String(asset.file_name),
        volume: 0.15,
        startOffset: 0,
      });
      setInspectorTab('music');
      setSelection({ kind: 'music' });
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
    setSelection({ kind: 'overlay', id: newOv.id });
    playTone('tick');
  }

  function addNewCue() {
    pushUndo();
    const rel = Number(Math.max(0, Math.min(mainDuration - 0.5, currentTime - hookDuration)).toFixed(2));
    const cue: CaptionCue = {
      id: `cue-${Date.now()}`,
      start_seconds: rel,
      end_seconds: Number(Math.min(mainDuration, rel + 2.5).toFixed(2)),
      text: 'New caption text',
    };
    setCues((prev) => [...prev, cue].sort((a, b) => a.start_seconds - b.start_seconds));
    setSelection({ kind: 'cue', id: cue.id });
    setInspectorTab('captions');
    setCaptionsEnabled(true);
    setCaptionsDirty(true);
  }

  async function handleSave(rerender: boolean) {
    if (!clip) return;
    setSaving(true);
    setErr('');
    try {
      const effectiveStart = enabledBeats.length > 0 ? Math.min(...enabledBeats.map((b) => b.start)) : Number(startSec);
      const effectiveEnd = enabledBeats.length > 0 ? Math.max(...enabledBeats.map((b) => b.end)) : Number(endSec);

      const timelineConfig = {
        version: 2,
        cropX,
        logoPosition,
        hookSegment: hookSeg.enabled ? hookSeg : { ...hookSeg, enabled: false },
        segments:
          beats.length > 0
            ? beats
            : [{ id: 'beat-1', start: Number(startSec), end: Number(endSec), role: 'core', text: '', enabled: true }],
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
          start_seconds: effectiveStart,
          end_seconds: Math.max(effectiveStart + 1, effectiveEnd),
          aspect_ratio: aspectRatio,
          framing_mode: framingMode,
          timeline_config: timelineConfig,
          // Only overwrite word-synced Whisper captions if user explicitly edited cues!
          edited_captions: captionsDirty
            ? cues.map((c) => ({
                start_seconds: Number(c.start_seconds),
                end_seconds: Number(c.end_seconds),
                text: c.text,
              }))
            : [],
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

  // Ruler tick spacing adapts cleanly to zoom level (`pxPerSec`)
  const { majorStep, minorStep } = useMemo(() => {
    if (pxPerSec >= 65) return { majorStep: 2, minorStep: 0.5 };
    if (pxPerSec >= 35) return { majorStep: 5, minorStep: 1 };
    if (pxPerSec >= 18) return { majorStep: 10, minorStep: 2 };
    return { majorStep: 15, minorStep: 5 };
  }, [pxPerSec]);

  const timelinePxWidth = Math.max(viewportWidth - 8, Math.ceil(totalDuration * pxPerSec) + 90);
  const playheadPx = currentTime * pxPerSec;

  if (loading || !clip) {
    return (
      <div className="fixed inset-0 bg-[#060911] z-50 flex items-center justify-center text-xs text-slate-400">
        {err || 'Loading Bang On Clip Studio...'}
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
  const filteredEpisodeSegs = transcriptQuery.trim()
    ? allEpisodeSegs.filter((s) => String(s.text || '').toLowerCase().includes(transcriptQuery.trim().toLowerCase()))
    : allEpisodeSegs;

  const selectedBeat = selection?.kind === 'beat' ? beats.find((b) => b.id === selection.id) || null : null;
  const selectedCue = selection?.kind === 'cue' ? cues.find((c) => c.id === selection.id) || null : null;
  const selectedOverlay = selection?.kind === 'overlay' ? overlays.find((o) => o.id === selection.id) || null : null;

  // Compute waveform bar heights slice for a given output range [outStart, outEnd]
  function renderWaveformBars(outStart: number, outEnd: number, accentClass: string) {
    const barCount = Math.max(12, Math.min(80, Math.floor(((outEnd - outStart) * pxPerSec) / 5)));
    const bars: React.ReactNode[] = [];
    for (let i = 0; i < barCount; i++) {
      const t = outStart + ((i + 0.5) / barCount) * (outEnd - outStart);
      let h = 0.25;
      if (waveformPeaks.length > 0) {
        const idx = Math.min(waveformPeaks.length - 1, Math.max(0, Math.floor((t / Math.max(0.1, totalDuration)) * waveformPeaks.length)));
        h = waveformPeaks[idx];
      } else {
        // Gentle deterministic speech cadence fallback before AudioContext finishes decoding
        h = 0.22 + 0.55 * Math.abs(Math.sin(t * 4.3 + i * 0.7) * Math.cos(t * 1.9));
      }
      bars.push(
        <span
          key={i}
          className={`flex-1 rounded-full ${accentClass}`}
          style={{ height: `${Math.round(Math.max(15, h * 100))}%` }}
        />
      );
    }
    return <div className="absolute inset-x-2 bottom-1 h-4 flex items-end gap-[2px] pointer-events-none opacity-65">{bars}</div>;
  }

  return (
    <div className="fixed inset-0 bg-[#060911] z-50 flex flex-col text-slate-100 select-none">
      {/* Clean Studio Top Bar */}
      <header className="h-13 shrink-0 px-4 bg-[#0B111E] border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer shrink-0 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <span className="h-4 w-px bg-white/10" />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Clip title..."
            className="bg-transparent border border-transparent hover:border-white/10 focus:border-sky-400/60 focus:bg-[#080C15] rounded-lg px-2.5 py-1 font-display font-bold text-sm text-white min-w-[180px] max-w-[380px] focus:outline-none truncate"
          />
          <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/30 text-amber-300 font-mono-tc text-[11px] font-bold shrink-0">
            {String(clip.quality_score || 0)}/99
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 mr-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo (⌘Z)"
              className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 disabled:opacity-30 text-slate-300 cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo (⌘⇧Z)"
              className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 disabled:opacity-30 text-slate-300 cursor-pointer disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Draft
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-sky-400 to-violet-400 hover:opacity-95 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-lg shadow-sky-500/15"
          >
            <Wand2 className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Render Clip'}
          </button>
          {isProducer && Boolean(clip.rendered_version_id) && clip.status !== 'approved' && (
            <button
              type="button"
              onClick={handleApprove}
              className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Approve
            </button>
          )}
        </div>
      </header>

      {err && (
        <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-200 flex items-center justify-between shrink-0">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="cursor-pointer p-0.5"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Middle Workspace: Monitor Stage + Clean Tabbed Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Center Monitor Stage */}
        <div className="flex-1 min-w-0 flex flex-col items-center justify-between py-3 px-4 bg-[radial-gradient(ellipse_at_center,_#0D1526_0%,_#060911_75%)] relative overflow-hidden">
          {/* Compact Top Monitor Pills */}
          <div className="flex items-center gap-2 text-[11px] shrink-0">
            {Boolean(clip.rendered_media_asset_id) && (
              <div className="flex rounded-lg bg-[#0D1424] border border-white/[0.09] p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewMode('rendered')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                    previewMode === 'rendered' ? 'bg-sky-500/25 text-sky-200 font-semibold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Rendered Output
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('source')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                    previewMode === 'source' ? 'bg-sky-500/25 text-sky-200 font-semibold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Raw Source
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowSafeZones((s) => !s)}
              className={`px-2.5 py-1 rounded-lg border cursor-pointer flex items-center gap-1 transition ${
                showSafeZones ? 'bg-sky-500/15 border-sky-400/40 text-sky-200' : 'bg-[#0D1424] border-white/[0.08] text-slate-400'
              }`}
            >
              {showSafeZones ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />} Safe Zones
            </button>
            <span className="px-2.5 py-1 rounded-lg bg-[#0D1424] border border-white/[0.07] text-slate-400 font-mono-tc">
              {aspectRatio} · {prettyStatus(framingMode)}
              {sb.wpm ? ` · ${String(sb.wpm)} WPM` : ''}
            </span>
          </div>

          {/* Aspect-Ratio Preview Canvas */}
          <div className="flex-1 min-h-0 w-full flex items-center justify-center py-2.5">
            <div
              onClick={togglePlay}
              className={`relative rounded-2xl overflow-hidden bg-black border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.75)] flex items-center justify-center cursor-pointer ${
                aspectRatio === '9:16'
                  ? 'h-full max-h-[430px] aspect-[9/16]'
                  : aspectRatio === '1:1'
                    ? 'h-full max-h-[400px] aspect-square'
                    : 'w-full max-w-[580px] aspect-video'
              }`}
            >
              {videoSrc ? (
                <video
                  ref={videoRef}
                  src={videoSrc}
                  muted={muted}
                  playsInline
                  onTimeUpdate={(e) => {
                    if (isScrubbing) return;
                    const rawT = e.currentTarget.currentTime;
                    if (previewMode === 'source') {
                      setCurrentTime(sourceToOutputTime(rawT));
                    } else {
                      setCurrentTime(Math.min(totalDuration, rawT));
                    }
                  }}
                  onEnded={() => setPlaying(false)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-xs text-slate-500 p-4 text-center">Click Render Clip to build preview</div>
              )}

              {/* Cold-Open Hook Badge */}
              {hookSeg.enabled && currentTime < hookDuration && (
                <div className="pointer-events-none absolute top-3 left-3 px-2 py-0.5 rounded bg-amber-400 text-[#070A12] font-bold text-[10px] tracking-wide uppercase shadow">
                  Cold-Open Hook
                </div>
              )}

              {/* Live B-Roll Overlay Preview (ONLY in Raw Source mode so Rendered Output never doubles!) */}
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
                      {activeOverlay.fileName}
                    </div>
                  )}
                </div>
              )}

              {/* Live Caption Preview (ONLY in Raw Source mode so Rendered Output never doubles!) */}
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

              {/* Social Safe Zones */}
              {showSafeZones && aspectRatio === '9:16' && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-x-3 top-[11%] bottom-[21%] border border-dashed border-sky-400/25 rounded-lg" />
                  <div className="absolute right-1.5 bottom-[24%] w-7 h-28 rounded-full border border-dashed border-white/15" />
                </div>
              )}
            </div>
          </div>

          {/* Pro Studio Transport Bar */}
          <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-[#0B111E] border border-white/[0.08] text-xs shrink-0">
            <button
              type="button"
              onClick={() => seekTo(currentTime - 5)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Back 5s"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                videoRef.current?.pause();
                setPlaying(false);
                seekTo(currentTime - 0.04);
              }}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Previous frame (←)"
            >
              <StepBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="w-8 h-8 rounded-full bg-sky-400 hover:bg-sky-300 text-[#070A12] flex items-center justify-center cursor-pointer shadow"
              title="Play / Pause (Space)"
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                videoRef.current?.pause();
                setPlaying(false);
                seekTo(currentTime + 0.04);
              }}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Next frame (→)"
            >
              <StepForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => seekTo(currentTime + 5)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Forward 5s"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-white/10 mx-0.5" />

            <span className="font-mono-tc text-xs tabular-nums min-w-[128px] text-center">
              <span className="text-sky-300 font-semibold">{fmtTC(currentTime)}</span>
              <span className="text-slate-600 mx-1">/</span>
              <span className="text-slate-400">{fmtTC(totalDuration)}</span>
            </span>

            <span className="h-4 w-px bg-white/10 mx-0.5" />

            <Select
              value={playbackRate}
              onChange={(val) => {
                setPlaybackRate(val);
                if (videoRef.current) videoRef.current.playbackRate = Number(val) || 1;
              }}
              size="sm"
              menuDirection="up"
              className="w-16"
              options={['0.5', '1', '1.25', '1.5', '2'].map((r) => ({ value: r, label: `${r}x` }))}
            />

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
              title={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Clean Right Inspector Panel */}
        <aside className="w-[370px] xl:w-[410px] shrink-0 bg-[#0B111E] border-l border-white/[0.08] flex flex-col min-h-0">
          <div className="grid grid-cols-4 border-b border-white/[0.07] shrink-0 text-xs">
            {[
              { id: 'edit', label: 'Edit', icon: Sliders },
              { id: 'captions', label: 'Captions', icon: Type },
              { id: 'media', label: 'B-Roll', icon: ImageIcon },
              { id: 'music', label: 'Music', icon: Music },
            ].map((t) => {
              const Icon = t.icon;
              const active = inspectorTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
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
            {/* TAB 1: EDIT (Selected Cut, Cold-Open Hook, Story Beats, Framing & Logo) */}
            {inspectorTab === 'edit' && (
              <>
                {/* Selected Beat Quick Inspector */}
                {selectedBeat && (
                  <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/35 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
                          Selected Cut · {selectedBeat.role}
                        </div>
                        <div className="font-mono-tc text-xs text-white mt-0.5">
                          {formatShortTime(selectedBeat.start)} → {formatShortTime(selectedBeat.end)}{' '}
                          <span className="text-sky-300">({Math.max(0, selectedBeat.end - selectedBeat.start).toFixed(1)}s)</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={splitAtPlayhead}
                          className="px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/15 text-[11px] text-white flex items-center gap-1 cursor-pointer"
                          title="Split cut at playhead (S)"
                        >
                          <Scissors className="w-3 h-3" /> Split
                        </button>
                        {beats.length > 1 && (
                          <button
                            type="button"
                            onClick={deleteSelected}
                            className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                            title="Delete selected cut"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <span className="text-[10px] text-slate-400">Trim In (or drag left edge)</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              pushUndo();
                              setBeats((prev) =>
                                prev.map((b) =>
                                  b.id === selectedBeat.id ? { ...b, start: Number(Math.max(0, b.start - 0.5).toFixed(2)) } : b
                                )
                              );
                            }}
                            className="px-2 py-1 rounded bg-[#080C15] hover:bg-white/10 text-[11px] cursor-pointer"
                          >
                            -0.5s
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              pushUndo();
                              setBeats((prev) =>
                                prev.map((b) =>
                                  b.id === selectedBeat.id ? { ...b, start: Number(Math.min(b.end - 0.4, b.start + 0.5).toFixed(2)) } : b
                                )
                              );
                            }}
                            className="px-2 py-1 rounded bg-[#080C15] hover:bg-white/10 text-[11px] cursor-pointer"
                          >
                            +0.5s
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] text-slate-400">Trim Out (or drag right edge)</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              pushUndo();
                              setBeats((prev) =>
                                prev.map((b) =>
                                  b.id === selectedBeat.id ? { ...b, end: Number(Math.max(b.start + 0.4, b.end - 0.5).toFixed(2)) } : b
                                )
                              );
                            }}
                            className="px-2 py-1 rounded bg-[#080C15] hover:bg-white/10 text-[11px] cursor-pointer"
                          >
                            -0.5s
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              pushUndo();
                              setBeats((prev) =>
                                prev.map((b) =>
                                  b.id === selectedBeat.id ? { ...b, end: Number(Math.min(sourceDuration, b.end + 0.5).toFixed(2)) } : b
                                )
                              );
                            }}
                            className="px-2 py-1 rounded bg-[#080C15] hover:bg-white/10 text-[11px] cursor-pointer"
                          >
                            +0.5s
                          </button>
                        </div>
                      </div>
                    </div>

                    {selectedBeat.text && (
                      <div className="text-[11px] text-slate-300 bg-[#080C15]/80 p-2 rounded-lg leading-relaxed line-clamp-3">
                        "{selectedBeat.text}"
                      </div>
                    )}
                  </div>
                )}

                {/* Cold-Open Hook Card */}
                <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-white">Cold-Open Hook (0:00)</div>
                      <div className="text-[11px] text-slate-400">Tease your strongest line first to stop the scroll</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hookSeg.enabled}
                      onClick={() => {
                        pushUndo();
                        setHookSeg((h) => ({ ...h, enabled: !h.enabled }));
                      }}
                      className={`w-10 h-5 rounded-full p-0.5 transition flex items-center cursor-pointer shrink-0 ${
                        hookSeg.enabled ? 'bg-amber-400 justify-end' : 'bg-white/10 justify-start'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full ${hookSeg.enabled ? 'bg-[#070A12]' : 'bg-slate-400'}`} />
                    </button>
                  </div>

                  {hookSeg.enabled && (
                    <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Hook Window</span>
                        <span className="font-mono-tc text-amber-300">
                          {formatShortTime(hookSeg.start)} → {formatShortTime(hookSeg.end)} ({hookDuration.toFixed(1)}s)
                        </span>
                      </div>
                      <input
                        value={hookSeg.text}
                        onChange={(e) => setHookSeg({ ...hookSeg, text: e.target.value })}
                        placeholder="Hook caption text..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-amber-400/60"
                      />
                    </div>
                  )}

                  {clipSentences.length > 0 && (
                    <details className="pt-1">
                      <summary className="text-[11px] text-amber-300/90 hover:text-amber-200 cursor-pointer font-medium">
                        Pick a spoken line from this clip as 0:00 Hook
                      </summary>
                      <div className="mt-2 max-h-36 overflow-y-auto space-y-1 pr-1">
                        {clipSentences.map((s, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              pushUndo();
                              setHookSeg({
                                enabled: true,
                                start: Number(Number(s.start_seconds).toFixed(2)),
                                end: Number(Math.min(Number(s.end_seconds), Number(s.start_seconds) + 4.5).toFixed(2)),
                                text: String(s.text || ''),
                              });
                              setSelection({ kind: 'hook' });
                              seekTo(0);
                              playTone('tick');
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#080C15] hover:bg-amber-400/15 border border-white/[0.05] hover:border-amber-400/40 text-[11px] text-slate-300 hover:text-amber-100 cursor-pointer transition line-clamp-2"
                          >
                            <span className="font-mono-tc text-amber-400 mr-1.5">{formatShortTime(Number(s.start_seconds))}</span>
                            {String(s.text)}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </div>

                {/* Add Spoken Moment from Full Episode Transcript */}
                {allEpisodeSegs.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-2.5">
                    <div className="font-semibold text-white">Add Spoken Moment to Timeline</div>
                    <input
                      value={transcriptQuery}
                      onChange={(e) => setTranscriptQuery(e.target.value)}
                      placeholder="Search transcript words..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 text-[11px] focus:outline-none focus:border-sky-400/60"
                    />
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                      {filteredEpisodeSegs.slice(0, 30).map((s, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            pushUndo();
                            const newId = `beat-${Date.now()}-${idx}`;
                            setBeats((prev) => [
                              ...prev,
                              {
                                id: newId,
                                start: Number(Number(s.start_seconds).toFixed(2)),
                                end: Number(Number(s.end_seconds).toFixed(2)),
                                role: 'core',
                                text: String(s.text || ''),
                                enabled: true,
                              },
                            ]);
                            setSelection({ kind: 'beat', id: newId });
                            playTone('tick');
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#080C15] hover:bg-sky-500/15 border border-white/[0.05] hover:border-sky-400/40 text-[11px] text-slate-300 cursor-pointer line-clamp-2"
                        >
                          <span className="font-mono-tc text-sky-400 mr-1.5">{formatShortTime(Number(s.start_seconds))}</span>
                          {String(s.text)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Framing, Aspect Ratio & Watermark */}
                <div className="p-3.5 rounded-xl bg-[#0F172A] border border-white/[0.08] space-y-3">
                  <div className="font-semibold text-white">Canvas & Framing</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Aspect Ratio</label>
                      <Select
                        value={aspectRatio}
                        onChange={setAspectRatio}
                        size="sm"
                        className="w-full"
                        options={[
                          { value: '9:16', label: '9:16 Vertical' },
                          { value: '1:1', label: '1:1 Square' },
                          { value: '16:9', label: '16:9 Wide' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Auto-Reframing</label>
                      <Select
                        value={framingMode}
                        onChange={setFramingMode}
                        size="sm"
                        className="w-full"
                        options={[
                          { value: 'auto', label: 'Auto Face Track' },
                          { value: 'active_speaker', label: 'Speaker 9:16' },
                          { value: 'split_2up', label: '2-Speaker Split' },
                          { value: 'panel_safe', label: 'Group Panel Safe' },
                          { value: 'manual_crop', label: 'Manual Crop' },
                        ]}
                      />
                    </div>
                  </div>
                  {framingMode === 'manual_crop' && (
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>Horizontal Pan</span>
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
                    <label className="block text-[11px] text-slate-400 mb-1">Bang On Watermark</label>
                    <Select
                      value={logoPosition}
                      onChange={setLogoPosition}
                      size="sm"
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

                {Boolean(clip.rationale) && (
                  <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-400/20 text-[11px] text-violet-200/90 leading-relaxed">
                    <div className="font-semibold text-violet-300 mb-0.5 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> Why AI Picked This Clip
                    </div>
                    {String(clip.rationale)}
                  </div>
                )}
              </>
            )}

            {/* TAB 2: CAPTIONS */}
            {inspectorTab === 'captions' && (
              <>
                {previewMode === 'rendered' && captionsDirty && (
                  <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center justify-between gap-2 text-[11px] text-sky-200">
                    <span>Click Render Clip to burn updated captions, or preview live on Raw Source.</span>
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

                {/* Selected Caption Cue + Full Cue List */}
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
                      No caption cues yet. Click <strong>Add Cue</strong> to add text at the playhead.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {cues.map((cue) => {
                        const isSel = selectedCue?.id === cue.id;
                        return (
                          <div
                            key={cue.id}
                            onClick={() => {
                              setSelection({ kind: 'cue', id: cue.id });
                              seekTo(hookDuration + cue.start_seconds);
                            }}
                            className={`p-2.5 rounded-xl border space-y-2 cursor-pointer transition ${
                              isSel ? 'bg-violet-500/15 border-violet-400/60' : 'bg-[#0F172A] border-white/[0.06] hover:border-white/15'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tc text-[10px] text-violet-300">
                                {formatShortTime(hookDuration + cue.start_seconds)} → {formatShortTime(hookDuration + cue.end_seconds)}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  pushUndo();
                                  setCues((prev) => prev.filter((x) => x.id !== cue.id));
                                  setCaptionsDirty(true);
                                }}
                                className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                            <input
                              value={cue.text}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                setCues((prev) => prev.map((x) => (x.id === cue.id ? { ...x, text: e.target.value } : x)));
                                setCaptionsDirty(true);
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/10 text-xs text-white focus:outline-none focus:border-violet-400/60"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 3: B-ROLL & OVERLAYS */}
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
                    {uploading === 'media' ? 'Uploading media...' : 'Upload Image, Graphic or B-Roll'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Drops onto V2 B-Roll right at the blue playhead</div>
                </label>

                {overlays.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-white">On Timeline ({overlays.length})</div>
                    {overlays.map((ov) => (
                      <div
                        key={ov.id}
                        onClick={() => {
                          setSelection({ kind: 'overlay', id: ov.id });
                          seekTo(ov.start);
                        }}
                        className={`p-3 rounded-xl border space-y-2.5 cursor-pointer ${
                          selectedOverlay?.id === ov.id ? 'bg-emerald-500/12 border-emerald-400/50' : 'bg-[#0F172A] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-white truncate">{ov.fileName}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              pushUndo();
                              setOverlays((prev) => prev.filter((x) => x.id !== ov.id));
                            }}
                            className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono-tc text-emerald-300">
                            {formatShortTime(ov.start)} → {formatShortTime(ov.end)}
                          </span>
                          <Select
                            value={ov.layout}
                            size="sm"
                            className="w-32"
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
                    ))}
                  </div>
                )}

                {visualAssets.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] text-slate-400">Or insert from Episode Media</div>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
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

            {/* TAB 4: BACKGROUND MUSIC */}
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
                    {uploading === 'music' ? 'Uploading audio...' : 'Upload Background Music (MP3 / WAV)'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Mixed cleanly beneath dialogue on render</div>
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
                        onClick={() => {
                          pushUndo();
                          setMusicTrack(null);
                        }}
                        className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer"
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
        </aside>
      </div>

      {/* PRO MULTI-TRACK NLE TIMELINE (Smooth Draggable Playhead, Zoom, Trim Handles, Split & Waveforms!) */}
      <section className="h-[268px] shrink-0 bg-[#090E1A] border-t border-white/[0.09] flex flex-col">
        {/* NLE Action Toolbar */}
        <div className="h-10 shrink-0 px-3 bg-[#0B111E] border-b border-white/[0.07] flex items-center justify-between gap-3 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={splitAtPlayhead}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-sky-500/20 hover:text-sky-200 text-slate-200 inline-flex items-center gap-1.5 cursor-pointer transition"
              title="Split video cut at playhead (S)"
            >
              <Scissors className="w-3.5 h-3.5 text-sky-400" /> Split <span className="text-[9px] text-slate-500 font-mono-tc">S</span>
            </button>
            <button
              type="button"
              disabled={!selection}
              onClick={deleteSelected}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-35 text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition"
              title="Delete selected item (Backspace)"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
            <button
              type="button"
              onClick={addNewCue}
              className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-violet-500/20 hover:text-violet-200 text-slate-300 inline-flex items-center gap-1 cursor-pointer transition"
            >
              <Plus className="w-3 h-3 text-violet-400" /> Caption
            </button>
            <span className="h-4 w-px bg-white/10 mx-0.5" />
            <button
              type="button"
              onClick={() => setSnapEnabled((s) => !s)}
              className={`px-2 py-1 rounded-lg border inline-flex items-center gap-1 cursor-pointer transition ${
                snapEnabled
                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                  : 'bg-white/[0.03] border-white/[0.07] text-slate-500 hover:text-slate-300'
              }`}
              title="Magnetic snap playhead & clips to edges"
            >
              <Magnet className="w-3 h-3" /> Snap
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 text-[10px] text-slate-500">
            <span>Drag blue handle to scrub · Drag clip edges to trim · Space to play</span>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.max(12, Math.round(z * 0.78)))}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={12}
              max={120}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="w-24 accent-sky-400 cursor-pointer"
              title="Timeline zoom"
            />
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.min(120, Math.round(z * 1.28)))}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitTimelineToView}
              className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/12 text-[10px] text-slate-300 inline-flex items-center gap-1 cursor-pointer"
              title="Fit entire clip to timeline width"
            >
              <Maximize2 className="w-3 h-3" /> Fit
            </button>
          </div>
        </div>

        {/* Sticky Track Labels + Scrollable Zoomable Canvas */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Track Headers */}
          <div className="w-36 shrink-0 border-r border-white/[0.08] bg-[#070B14] flex flex-col text-[11px] z-20">
            <div className="h-7 px-3 flex items-center justify-between text-[10px] font-mono-tc text-slate-500 border-b border-white/[0.07]">
              <span>TRACKS</span>
              <span className="text-slate-600">{beatSpans.length} cut{beatSpans.length === 1 ? '' : 's'}</span>
            </div>
            <button
              type="button"
              onClick={() => setInspectorTab('media')}
              className="h-10 px-3 flex items-center gap-2 text-emerald-300/90 border-b border-white/[0.05] hover:bg-white/[0.03] cursor-pointer text-left"
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate font-medium">V2 · B-Roll</span>
            </button>
            <div className="h-11 px-3 flex items-center justify-between gap-1 text-violet-300/90 border-b border-white/[0.05] hover:bg-white/[0.03]">
              <button
                type="button"
                onClick={() => setInspectorTab('captions')}
                className="flex items-center gap-2 min-w-0 cursor-pointer text-left"
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-medium">T1 · Captions</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCaptionsEnabled((v) => !v);
                  setCaptionsDirty(true);
                }}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                title={captionsEnabled ? 'Hide captions' : 'Show captions'}
              >
                {captionsEnabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-slate-600" />}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setInspectorTab('edit')}
              className="h-16 px-3 flex items-center gap-2 text-sky-300 border-b border-white/[0.05] hover:bg-white/[0.03] cursor-pointer text-left"
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate font-semibold">V1 · Video</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('music')}
              className="h-10 px-3 flex items-center gap-2 text-rose-300/90 hover:bg-white/[0.03] cursor-pointer text-left"
            >
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate font-medium">A1 · Music</span>
            </button>
          </div>

          {/* Scrollable Interactive Multi-Track Canvas */}
          <div
            ref={scrollWrapRef}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey || e.altKey) {
                e.preventDefault();
                setPxPerSec((z) => Math.max(12, Math.min(120, Math.round(z - e.deltaY * 0.08))));
              }
            }}
            className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[#080C16]"
          >
            <div
              ref={trackAreaRef}
              style={{ width: `${timelinePxWidth}px` }}
              className="relative min-h-full"
            >
              {/* 1. Interactive Timecode Ruler — click OR hold & drag anywhere to scrub smoothly! */}
              <div
                onPointerDown={startScrub}
                className="h-7 border-b border-white/[0.08] bg-[#0B1020] relative cursor-ew-resize"
              >
                {Array.from({ length: Math.ceil(totalDuration / minorStep) + 1 }).map((_, idx) => {
                  const t = Number((idx * minorStep).toFixed(2));
                  if (t > totalDuration + minorStep) return null;
                  const isMajor = Math.abs(t % majorStep) < 0.01 || Math.abs((t % majorStep) - majorStep) < 0.01;
                  return (
                    <div
                      key={idx}
                      style={{ left: `${t * pxPerSec}px` }}
                      className="absolute bottom-0 pointer-events-none"
                    >
                      <div className={`w-px ${isMajor ? 'h-3 bg-slate-500/80' : 'h-1.5 bg-slate-700/80'}`} />
                      {isMajor && (
                        <span className="absolute -top-3.5 left-1 font-mono-tc text-[9px] text-slate-400 whitespace-nowrap">
                          {fmtRulerTick(t)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 2. V2: B-Roll Overlay Track */}
              <div
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) startScrub(e);
                }}
                className="h-10 border-b border-white/[0.05] relative"
              >
                {overlays.length === 0 ? (
                  <div className="h-full flex items-center pl-3 pointer-events-none text-[10px] text-slate-600">
                    Drop B-roll or images from the B-Roll tab
                  </div>
                ) : (
                  overlays.map((ov) => {
                    const left = ov.start * pxPerSec;
                    const width = Math.max(30, (ov.end - ov.start) * pxPerSec);
                    const isSel = selection?.kind === 'overlay' && selection.id === ov.id;
                    return (
                      <div
                        key={ov.id}
                        style={{ left: `${left}px`, width: `${width}px` }}
                        onPointerDown={(e) => {
                          setSelection({ kind: 'overlay', id: ov.id });
                          setInspectorTab('media');
                          startItemDrag(e, 'move-overlay', ov.start, ov.end, ov.id);
                        }}
                        className={`group absolute top-1.5 h-7 rounded-md px-2.5 flex items-center text-[10px] font-medium overflow-hidden cursor-grab active:cursor-grabbing border transition-colors ${
                          isSel
                            ? 'bg-emerald-500/35 border-emerald-300 text-white shadow'
                            : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/28'
                        }`}
                      >
                        <div
                          onPointerDown={(e) => startItemDrag(e, 'trim-overlay-l', ov.start, ov.end, ov.id)}
                          className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-emerald-300/60"
                          title="Drag to trim start"
                        />
                        <span className="truncate pointer-events-none">{ov.fileName}</span>
                        <div
                          onPointerDown={(e) => startItemDrag(e, 'trim-overlay-r', ov.start, ov.end, ov.id)}
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-emerald-300/60"
                          title="Drag to trim end"
                        />
                      </div>
                    );
                  })
                )}
              </div>

              {/* 3. T1: Captions Track (Exact pixel coordinates, zero overlap, drag to move & trim!) */}
              <div
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) startScrub(e);
                }}
                className="h-11 border-b border-white/[0.05] relative"
              >
                {captionsEnabled ? (
                  cues.map((cue) => {
                    const left = (hookDuration + cue.start_seconds) * pxPerSec;
                    const width = Math.max(24, (cue.end_seconds - cue.start_seconds) * pxPerSec - 2);
                    const isSel = selection?.kind === 'cue' && selection.id === cue.id;
                    return (
                      <div
                        key={cue.id}
                        style={{ left: `${left}px`, width: `${width}px` }}
                        onPointerDown={(e) => {
                          setSelection({ kind: 'cue', id: cue.id });
                          setInspectorTab('captions');
                          startItemDrag(e, 'move-cue', cue.start_seconds, cue.end_seconds, cue.id);
                        }}
                        title={cue.text}
                        className={`group absolute top-2 h-7 rounded-md px-2 flex items-center text-[10px] overflow-hidden cursor-grab active:cursor-grabbing border transition-colors ${
                          isSel
                            ? 'bg-violet-500/45 border-violet-300 text-white shadow'
                            : 'bg-violet-500/20 border-violet-400/40 text-violet-100 hover:bg-violet-500/30'
                        }`}
                      >
                        <div
                          onPointerDown={(e) => startItemDrag(e, 'trim-cue-l', cue.start_seconds, cue.end_seconds, cue.id)}
                          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-violet-300/70"
                        />
                        <span className="truncate pointer-events-none">{cue.text}</span>
                        <div
                          onPointerDown={(e) => startItemDrag(e, 'trim-cue-r', cue.start_seconds, cue.end_seconds, cue.id)}
                          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-violet-300/70"
                        />
                      </div>
                    );
                  })
                ) : (
                  <div className="h-full flex items-center pl-3 pointer-events-none text-[10px] text-slate-600">
                    Captions hidden — click the eye icon to enable
                  </div>
                )}
              </div>

              {/* 4. V1: Main Video & Hook Track (Sequential magnetic blocks + real waveform + draggable trim handles!) */}
              <div
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) startScrub(e);
                }}
                className="h-16 border-b border-white/[0.05] relative"
              >
                {/* Cold-Open Hook Block at 0:00 */}
                {hookSeg.enabled && hookDuration > 0 && (
                  <div
                    style={{ left: '0px', width: `${Math.max(36, hookDuration * pxPerSec - 2)}px` }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelection({ kind: 'hook' });
                      setInspectorTab('edit');
                    }}
                    className={`group absolute top-2 h-12 rounded-lg overflow-hidden border cursor-pointer transition-colors ${
                      selection?.kind === 'hook'
                        ? 'bg-amber-500/25 border-amber-300 shadow-[0_0_0_1px_rgba(252,211,77,0.4)]'
                        : 'bg-amber-500/15 border-amber-400/60 hover:bg-amber-500/22'
                    }`}
                    title={`Cold-Open Hook (${hookDuration.toFixed(1)}s): ${hookSeg.text}`}
                  >
                    <div className="px-2.5 pt-1 flex items-center justify-between gap-1 text-[10px] font-semibold text-amber-200">
                      <span className="truncate">HOOK</span>
                      <span className="font-mono-tc text-amber-300/80 shrink-0">{hookDuration.toFixed(1)}s</span>
                    </div>
                    {renderWaveformBars(0, hookDuration, 'bg-amber-300')}
                    <div
                      onPointerDown={(e) => startItemDrag(e, 'trim-hook-l', hookSeg.start, hookSeg.end)}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-amber-300/0 group-hover:bg-amber-300/45 flex items-center justify-center"
                      title="Drag to trim hook start"
                    >
                      <span className="w-0.5 h-5 rounded-full bg-amber-200/70 opacity-0 group-hover:opacity-100" />
                    </div>
                    <div
                      onPointerDown={(e) => startItemDrag(e, 'trim-hook-r', hookSeg.start, hookSeg.end)}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-amber-300/0 group-hover:bg-amber-300/45 flex items-center justify-center"
                      title="Drag to trim hook end"
                    >
                      <span className="w-0.5 h-5 rounded-full bg-amber-200/70 opacity-0 group-hover:opacity-100" />
                    </div>
                  </div>
                )}

                {/* Sequential Stitched Story Beats */}
                {beatSpans.map((sp) => {
                  const left = sp.outStart * pxPerSec;
                  const width = Math.max(36, sp.dur * pxPerSec - 2);
                  const isSel = selection?.kind === 'beat' && selection.id === sp.beat.id;
                  return (
                    <React.Fragment key={sp.beat.id}>
                      {/* Sleek Cut-Seam Marker where boring filler was skipped! */}
                      {sp.gapFromPrev >= 1.0 && (
                        <div
                          style={{ left: `${left - 6}px` }}
                          title={`Smart jump-cut: skipped ${sp.gapFromPrev}s of filler`}
                          className="absolute top-0.5 z-10 w-3 h-3 rounded-full bg-[#090E1A] border border-amber-400/80 flex items-center justify-center text-[7px] text-amber-300 pointer-events-auto"
                        >
                          ✂
                        </div>
                      )}
                      <div
                        style={{ left: `${left}px`, width: `${width}px` }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelection({ kind: 'beat', id: sp.beat.id });
                          setInspectorTab('edit');
                        }}
                        className={`group absolute top-2 h-12 rounded-lg overflow-hidden border cursor-pointer transition-colors ${
                          isSel
                            ? 'bg-sky-500/28 border-sky-300 shadow-[0_0_0_1px_rgba(125,211,252,0.45)]'
                            : 'bg-[#13223A] border-sky-400/40 hover:bg-sky-500/22'
                        }`}
                        title={`Cut ${sp.index + 1} (${formatShortTime(sp.beat.start)} → ${formatShortTime(sp.beat.end)} · ${sp.dur.toFixed(1)}s)`}
                      >
                        <div className="px-2.5 pt-1 flex items-center justify-between gap-1.5 text-[10px]">
                          <span className="font-semibold text-sky-100 truncate">
                            {beatSpans.length > 1 ? `Cut ${sp.index + 1}` : 'Main Video'}
                            {sp.beat.text && width > 130 ? (
                              <span className="font-normal text-sky-200/70 ml-1.5">{sp.beat.text}</span>
                            ) : null}
                          </span>
                          <span className="font-mono-tc text-sky-300/90 shrink-0">{sp.dur.toFixed(1)}s</span>
                        </div>
                        {renderWaveformBars(sp.outStart, sp.outEnd, 'bg-sky-300')}

                        {/* Left Trim Handle */}
                        <div
                          onPointerDown={(e) => {
                            setSelection({ kind: 'beat', id: sp.beat.id });
                            startItemDrag(e, 'trim-beat-l', sp.beat.start, sp.beat.end, sp.beat.id);
                          }}
                          className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize bg-sky-300/0 group-hover:bg-sky-300/40 flex items-center justify-center transition-colors"
                          title="Drag to trim cut start"
                        >
                          <span className="w-0.5 h-5 rounded-full bg-white/80 opacity-0 group-hover:opacity-100" />
                        </div>

                        {/* Right Trim Handle */}
                        <div
                          onPointerDown={(e) => {
                            setSelection({ kind: 'beat', id: sp.beat.id });
                            startItemDrag(e, 'trim-beat-r', sp.beat.start, sp.beat.end, sp.beat.id);
                          }}
                          className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize bg-sky-300/0 group-hover:bg-sky-300/40 flex items-center justify-center transition-colors"
                          title="Drag to trim cut end"
                        >
                          <span className="w-0.5 h-5 rounded-full bg-white/80 opacity-0 group-hover:opacity-100" />
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* 5. A1: Background Music Track */}
              <div
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) startScrub(e);
                }}
                className="h-10 relative"
              >
                {musicTrack ? (
                  <div
                    style={{ left: '0px', width: `${Math.max(60, totalDuration * pxPerSec)}px` }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelection({ kind: 'music' });
                      setInspectorTab('music');
                    }}
                    className={`absolute top-1.5 h-7 rounded-md px-2.5 flex items-center justify-between text-[10px] border cursor-pointer ${
                      selection?.kind === 'music'
                        ? 'bg-rose-500/30 border-rose-300 text-white'
                        : 'bg-rose-500/18 border-rose-400/50 text-rose-100 hover:bg-rose-500/25'
                    }`}
                  >
                    <span className="truncate">♪ {musicTrack.fileName}</span>
                    <span className="font-mono-tc text-rose-200/90 shrink-0 ml-2">{Math.round(musicTrack.volume * 100)}%</span>
                  </div>
                ) : (
                  <div className="h-full flex items-center pl-3 pointer-events-none text-[10px] text-slate-600">
                    Add background music or beat in the Music tab
                  </div>
                )}
              </div>

              {/* TRUE SMOOTH DRAGGABLE BLUE PLAYHEAD (Wide grab handle + live scrubbing timecode pill!) */}
              <div
                style={{ transform: `translate3d(${playheadPx}px, 0, 0)` }}
                className="absolute top-0 bottom-0 left-0 z-30 pointer-events-none will-change-transform"
              >
                {/* Big Grab Handle in Ruler */}
                <div
                  onPointerDown={startScrub}
                  title="Drag to scrub timeline"
                  className="pointer-events-auto absolute top-0 -left-2.5 w-5 h-6 flex flex-col items-center cursor-grab active:cursor-grabbing group"
                >
                  <div className="w-3.5 h-3.5 rounded-t-sm bg-sky-400 group-hover:bg-sky-300 shadow-[0_0_10px_rgba(56,189,248,0.85)]" />
                  <div className="w-0 h-0 border-l-[7px] border-l-transparent border-r-[7px] border-r-transparent border-t-[6px] border-t-sky-400 group-hover:border-t-sky-300" />
                </div>

                {/* Live Floating Timecode Pill while Scrubbing */}
                {isScrubbing && (
                  <div className="absolute -top-6 -translate-x-1/2 px-2 py-0.5 rounded-md bg-sky-400 text-[#070A12] font-mono-tc text-[10px] font-bold shadow-lg whitespace-nowrap">
                    {fmtTC(currentTime)}
                  </div>
                )}

                {/* Wide Invisible Drag Strip along Needle + Crisp 2px Glowing Beam */}
                <div
                  onPointerDown={startScrub}
                  className="pointer-events-auto absolute top-5 bottom-0 -left-2 w-4 cursor-ew-resize flex justify-center"
                >
                  <div className="w-[2px] h-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

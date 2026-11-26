import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileAudio,
  FileText,
  FileVideo,
  FolderSymlink,
  HardDrive,
  Image as ImageIcon,
  Lock,
  Scissors,
  ShieldCheck,
  Trash2,
  Upload,
  Video,
  X,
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
  function normalizeTab(t?: string): string {
    if (!t) return 'overview';
    if (t === 'handover' || t === 'media') return 'footage';
    return t;
  }

  const [tab, setTab] = useState(normalizeTab(initialTab));
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [aiBrief, setAiBrief] = useState<{ markdown: string } | null>(null);

  // Handover state
  const [prodNotes, setProdNotes] = useState('');
  const [missingNotes, setMissingNotes] = useState('');
  const [hasMissing, setHasMissing] = useState(false);
  const [handoverBusy, setHandoverBusy] = useState(false);

  // Media upload + drag & drop + NAS link
  const [uploadRole, setUploadRole] = useState('raw_camera');
  const [camSource, setCamSource] = useState('');
  const [customCamMode, setCustomCamMode] = useState(false);
  const [uploadingText, setUploadingText] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [showLinkNas, setShowLinkNas] = useState(false);
  const [nasRelPath, setNasRelPath] = useState('');
  const [linkingNas, setLinkingNas] = useState(false);

  // Version submission (direct 1-step edit cut upload + optional existing video picker)
  const [verAssetId, setVerAssetId] = useState('');
  const [verDelId, setVerDelId] = useState('');
  const [verNotes, setVerNotes] = useState('');
  const [pendingCutFile, setPendingCutFile] = useState<File | null>(null);
  const [cutDragOver, setCutDragOver] = useState(false);
  const [cutBusyText, setCutBusyText] = useState('');
  const [useExistingCutVideo, setUseExistingCutVideo] = useState(false);

  // Packaging + AI SEO state
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgAltTitles, setPkgAltTitles] = useState<string[]>([]);
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgTags, setPkgTags] = useState('');
  const [pkgKeywords, setPkgKeywords] = useState('');
  const [generatingSeo, setGeneratingSeo] = useState(false);
  const [seoGrounding, setSeoGrounding] = useState<{
    source: 'video_multimodal' | 'video_transcript';
    segmentCount: number;
    wordCount: number;
    framesAnalyzed?: number;
    visualSummary?: string | null;
    youtubeBenchmarks?: Array<{ title: string; views: number; channel: string }>;
    videoFileName: string | null;
    durationSeconds: number;
    transcribedOnDemand: boolean;
    detectedTopics: string[];
  } | null>(null);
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
    if (initialTab) setTab(normalizeTab(initialTab));
  }, [initialTab]);

  function switchTab(nextTab: string) {
    setTab(nextTab);
    setErr('');
  }

  if (!data) return <div className="p-6 text-[13px] text-[#85858B]">{err || 'Loading episode...'}</div>;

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

  const hasVideo = media.some((m) => Boolean(m.width) && m.asset_role !== 'clip_export');
  const handoverFiles = media.filter((m) =>
    ['raw_camera', 'audio', 'screen_recording', 'graphics'].includes(String(m.asset_role))
  );
  const cutSelectableVideos = media
    .filter((m) => Boolean(m.width) && !['clip_export', 'thumbnail', 'review_proxy'].includes(String(m.asset_role)))
    .sort((a, b) => (a.asset_role === 'master_export' ? -1 : b.asset_role === 'master_export' ? 1 : 0));
  const isHandoverVerified = handover?.status === 'verified';

  async function flash(text: string, tone: 'success' | 'tick' = 'success') {
    setErr('');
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

  async function uploadFilesList(files: FileList | File[]) {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setErr('');
    try {
      for (let i = 0; i < arr.length; i++) {
        const file = arr[i];
        setUploadingText(arr.length > 1 ? `Uploading ${i + 1} of ${arr.length}: ${file.name}...` : `Uploading ${file.name}...`);
        const fd = new FormData();
        fd.append('episode_id', episodeId);
        fd.append('asset_role', uploadRole);
        if (camSource.trim()) fd.append('camera_source', camSource.trim());
        fd.append('file', file);
        await api('/api/media/upload', { method: 'POST', body: fd, isFormData: true });
      }
      await flash(arr.length === 1 ? `Uploaded & verified ${arr[0].name}` : `Uploaded & verified ${arr.length} files`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Upload failed');
    } finally {
      setUploadingText('');
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      await uploadFilesList(e.target.files);
      e.target.value = '';
    }
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (uploadingText) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await uploadFilesList(e.dataTransfer.files);
    }
  }

  async function linkExistingNasFile(e: React.FormEvent) {
    e.preventDefault();
    if (!nasRelPath.trim()) return;
    setLinkingNas(true);
    setErr('');
    try {
      await api('/api/media/register', {
        method: 'POST',
        body: {
          episode_id: episodeId,
          relative_path: nasRelPath.trim(),
          asset_role: uploadRole,
          camera_source: camSource.trim() || undefined,
          queue_proxy: uploadRole === 'raw_camera',
        },
      });
      setNasRelPath('');
      setShowLinkNas(false);
      await flash('Linked & verified NAS file');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not find file at that NAS path');
    } finally {
      setLinkingNas(false);
    }
  }

  async function unlinkMediaAsset(assetId: string, fileName: string) {
    if (!window.confirm(`Remove "${fileName}" from this episode list? The original file on your NAS is never deleted.`)) return;
    setErr('');
    try {
      await api(`/api/media/${assetId}`, { method: 'DELETE' });
      await flash(`Removed "${fileName}" from episode list`, 'tick');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not remove file');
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
          groundedIn?: {
            source: 'video_multimodal' | 'video_transcript';
            segmentCount: number;
            wordCount: number;
            framesAnalyzed?: number;
            visualSummary?: string | null;
            youtubeBenchmarks?: Array<{ title: string; views: number; channel: string }>;
            videoFileName: string | null;
            durationSeconds: number;
            transcribedOnDemand: boolean;
            detectedTopics: string[];
          };
        };
      }>(`/api/deliverables/${mainDel.id}/packaging/ai-generate`, { method: 'POST' });
      const s = res.suggestion;
      setPkgTitle(s.primary_title);
      setPkgAltTitles(s.alt_titles || []);
      setPkgDesc(s.description);
      setPkgTags((s.hashtags || []).join(', '));
      setPkgKeywords((s.keywords || []).join(', '));
      setSeoGrounding(s.groundedIn || null);
      playTone('success');
      setMsg(
        s.groundedIn
          ? `SEO generated after ${s.groundedIn.framesAnalyzed ? `watching ${s.groundedIn.framesAnalyzed} video frames, ` : ''}analyzing ${s.groundedIn.wordCount.toLocaleString()} spoken words${s.groundedIn.youtubeBenchmarks?.length ? `, and researching ${s.groundedIn.youtubeBenchmarks.length} top YouTube videos` : ''} — review & save.`
          : 'SEO generated from video — review & save.'
      );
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

  async function saveHandoverNotes() {
    setHandoverBusy(true);
    setErr('');
    try {
      const autoCams = handoverFiles.filter((m) => m.asset_role === 'raw_camera' || m.asset_role === 'screen_recording').length;
      const autoAudio = handoverFiles.filter((m) => m.asset_role === 'audio').length;
      await api(`/api/episodes/${episodeId}/handover`, {
        method: 'POST',
        body: {
          camera_count: autoCams,
          audio_track_count: autoAudio,
          production_notes: prodNotes,
          missing_items_notes: missingNotes,
          has_missing_items: hasMissing,
          confirm_handover: false,
        },
      });
      await flash(hasMissing ? 'Missing footage flagged for Producer' : 'Handover notes saved', 'tick');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not save notes');
    } finally {
      setHandoverBusy(false);
    }
  }

  // Single unified 1-click action: confirms handover AND verifies file integrity (SHA-256)
  async function completeAndVerifyHandover() {
    if (handoverFiles.length === 0) {
      setErr('Upload or link at least one footage file on the right before completing handover.');
      return;
    }
    setHandoverBusy(true);
    setErr('');
    try {
      const autoCams = handoverFiles.filter((m) => m.asset_role === 'raw_camera' || m.asset_role === 'screen_recording').length;
      const autoAudio = handoverFiles.filter((m) => m.asset_role === 'audio').length;
      await api(`/api/episodes/${episodeId}/handover`, {
        method: 'POST',
        body: {
          camera_count: autoCams,
          audio_track_count: autoAudio,
          production_notes: prodNotes,
          missing_items_notes: '',
          has_missing_items: false,
          confirm_handover: true,
        },
      });
      const res = await api<{ verifiedCount: number }>(`/api/episodes/${episodeId}/handover/verify`, { method: 'POST' });
      await flash(`Handover complete — verified ${res.verifiedCount} file${res.verifiedCount === 1 ? '' : 's'} on storage`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Verification failed');
    } finally {
      setHandoverBusy(false);
    }
  }

  async function reverifyHandover() {
    setHandoverBusy(true);
    setErr('');
    try {
      const res = await api<{ verifiedCount: number }>(`/api/episodes/${episodeId}/handover/verify`, { method: 'POST' });
      await flash(`Re-verified ${res.verifiedCount} file${res.verifiedCount === 1 ? '' : 's'} with SHA-256`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Verification failed');
    } finally {
      setHandoverBusy(false);
    }
  }

  async function submitNewVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!verDelId) return setErr('Choose a deliverable');
    if (!pendingCutFile && !verAssetId) {
      return setErr('Drop or choose a video cut file to upload for review');
    }
    setErr('');
    setCutBusyText(pendingCutFile ? `Uploading ${pendingCutFile.name}...` : 'Submitting cut...');
    try {
      let targetAssetId = verAssetId;
      if (pendingCutFile) {
        const fd = new FormData();
        fd.append('episode_id', episodeId);
        fd.append('asset_role', 'master_export');
        fd.append('file', pendingCutFile);
        const up = await api<{ asset: { id: string } }>('/api/media/upload', {
          method: 'POST',
          body: fd,
          isFormData: true,
        });
        targetAssetId = up.asset.id;
        setCutBusyText('Creating review version...');
      }
      await api(`/api/deliverables/${verDelId}/versions`, {
        method: 'POST',
        body: { media_asset_id: targetAssetId, change_notes: verNotes },
      });
      setPendingCutFile(null);
      setVerAssetId('');
      setVerNotes('');
      setUseExistingCutVideo(false);
      await flash('Cut uploaded & submitted for review');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Cut submission failed');
    } finally {
      setCutBusyText('');
    }
  }

  async function triggerClipFactory() {
    if (!hasVideo) {
      setErr('Upload a video file first before generating clips.');
      return;
    }
    setErr('');
    try {
      await api(`/api/episodes/${episodeId}/generate-clips`, { method: 'POST', body: {} });
      await flash('Clip Factory started — track progress in Clip Factory');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not start Clip Factory');
    }
  }

  const stageByKey = (k: string) => progress.stages.find((s) => s.key === k)?.state;

  // ONE unified 6-stage interactive navigation bar (no more confusing duplicate top + bottom rows!)
  const unifiedStages = [
    {
      id: 'overview',
      num: '01',
      label: 'Overview',
      meta: (ep.editor_name as string) || 'Assign editor',
      done: stageByKey('assigned') === 'completed',
    },
    {
      id: 'footage',
      num: '02',
      label: 'Footage',
      meta: handoverFiles.length > 0 ? `${handoverFiles.length} file${handoverFiles.length === 1 ? '' : 's'}` : 'Upload raw',
      done: stageByKey('handover') === 'completed' && stageByKey('verified') === 'completed',
    },
    {
      id: 'versions',
      num: '03',
      label: 'Cuts & Review',
      meta: versions.length > 0 ? `${versions.length} cut${versions.length === 1 ? '' : 's'}` : 'No cuts yet',
      done: stageByKey('review') === 'completed',
    },
    {
      id: 'clips',
      num: '04',
      label: 'Clips',
      meta: clips.length > 0 ? `${clips.length} clip${clips.length === 1 ? '' : 's'}` : 'Clip Factory',
      done: stageByKey('clips') === 'completed',
    },
    {
      id: 'packaging',
      num: '05',
      label: 'Packaging',
      meta: thumbnails.length > 0 ? `${thumbnails.length} thumb${thumbnails.length === 1 ? '' : 's'}` : 'SEO & Thumbs',
      done: stageByKey('approved') === 'completed',
    },
    {
      id: 'publishing',
      num: '06',
      label: 'Publishing',
      meta: publications.length > 0 ? `${publications.length} scheduled` : 'Release',
      done: stageByKey('published') === 'completed',
    },
  ];
  const nextPendingStageId = unifiedStages.find((s) => !s.done)?.id || null;

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto page-enter">
      {/* Header with Unified 6-Stage Navigation Rail */}
      <div className="hud-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <button
              onClick={() => onNavigate({ page: 'episodes', showId: ep.show_id as string })}
              className="text-[12px] text-[#85858B] hover:text-[#EDEDED] inline-flex items-center gap-1.5 mb-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} /> {ep.show_title as string} episodes
            </button>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-mono-tc text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#232325] text-[#EDEDED] border border-[rgba(237,237,237,0.08)]">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: ep.brand_color as string }} />
                {ep.code as string}
              </span>
              <h1 className="text-[22px] font-medium text-[#EDEDED] tracking-[-0.02em]">{ep.title as string}</h1>
              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusColor(ep.status as string)}`}>
                {prettyStatus(ep.status as string)}
              </span>
            </div>
            <div className="text-[12px] text-[#85858B] mt-1.5 flex items-center gap-2">
              <span>{ep.show_title as string} · {ep.season_title as string}</span>
              <span className="text-[#606066]">·</span>
              <span className="font-mono-tc text-[#A1A1A6]">{progress.percent}% complete</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canEdit && (
              <button
                onClick={triggerClipFactory}
                disabled={!hasVideo}
                title={hasVideo ? 'Transcribe speech and find short clips automatically' : 'Upload a video first to find clips'}
                className={`h-9 px-3.5 rounded-lg text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors ${
                  hasVideo
                    ? 'btn-primary cursor-pointer'
                    : 'bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[#606066] cursor-not-allowed'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" strokeWidth={1.5} /> Find clips
              </button>
            )}
            {isProducer && (
              <button
                onClick={archiveEpisode}
                className="h-9 w-9 rounded-lg btn-secondary inline-flex items-center justify-center text-[#85858B] hover:text-[#E5484D] cursor-pointer"
                title="Archive episode"
              >
                <Archive className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        {/* Single Unified 6-Stage Interactive Pipeline Bar */}
        <div className="mt-5 pt-4 border-t border-[rgba(237,237,237,0.08)] space-y-3">
          <div className="h-1 w-full rounded-full bg-[#232325] overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${progress.percent}%`, backgroundColor: ep.brand_color as string }}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {unifiedStages.map((st) => {
              const isSelected = tab === st.id;
              const isNext = nextPendingStageId === st.id;
              return (
                <button
                  key={st.id}
                  onClick={() => switchTab(st.id)}
                  className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'nav-active border-[rgba(237,237,237,0.16)] text-[#EDEDED]'
                      : st.done
                        ? 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#EDEDED] hover:border-[rgba(237,237,237,0.14)]'
                        : 'bg-[#141415] border-[rgba(237,237,237,0.06)] text-[#85858B] hover:text-[#EDEDED] hover:border-[rgba(237,237,237,0.12)]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono-tc">
                    <span className={isSelected ? 'text-[#EDEDED] font-medium' : 'text-[#85858B]'}>{st.num}</span>
                    {st.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#4CC38A]" strokeWidth={1.5} />
                    ) : isNext ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.10)] text-[#EDEDED] font-sans text-[10px] font-medium">Next</span>
                    ) : null}
                  </div>
                  <div className="text-[13px] font-medium mt-1.5 truncate">{st.label}</div>
                  <div className={`text-[11px] mt-0.5 truncate ${isSelected ? 'text-[#A1A1A6]' : 'text-[#606066]'}`}>{st.meta}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[12px] text-[#EDEDED] flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-[#85858B] hover:text-[#EDEDED] cursor-pointer p-0.5" title="Dismiss">
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-lg bg-[#E5484D]/10 border border-[#E5484D]/25 text-[12px] text-[#E5484D] flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="text-[#E5484D]/80 hover:text-[#E5484D] cursor-pointer p-0.5" title="Dismiss">
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* STAGE 01: OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Assignment & editing notes</h2>
              <button
                type="button"
                onClick={async () => {
                  const res = await api<{ markdown: string }>(`/api/episodes/${episodeId}/ai-brief`);
                  setAiBrief(res);
                }}
                title="Creates a clean copy-paste summary of this episode's notes, files, and feedback"
                className="h-8 px-3 rounded-lg btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Copy editor brief
              </button>
            </div>
            {aiBrief && (
              <div className="p-3.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-medium text-[#EDEDED]">Shareable editor handover brief</div>
                    <div className="text-[12px] text-[#85858B]">
                      Copy and paste this summary to brief an editor on files, notes, and open revisions
                    </div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(aiBrief.markdown);
                        setMsg('Copied editor brief to clipboard');
                        playTone('tick');
                      }}
                      className="h-7 px-2.5 rounded-md btn-primary text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ClipboardCopy className="w-3 h-3" strokeWidth={1.5} /> Copy
                    </button>
                    <button type="button" onClick={() => setAiBrief(null)} className="h-7 w-7 rounded-md btn-secondary inline-flex items-center justify-center cursor-pointer">
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
                <pre className="p-3 rounded-lg bg-[#0F0F10] border border-[rgba(237,237,237,0.06)] text-[11px] font-mono-tc text-[#A1A1A6] whitespace-pre-wrap max-h-44 overflow-y-auto">
                  {aiBrief.markdown}
                </pre>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px]">
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Editor</label>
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
                <label className="block text-[#A1A1A6] mb-1.5">Status</label>
                {isProducer ? (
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
                ) : (
                  <div
                    className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-2 text-[13px] text-[#A1A1A6]"
                    title="Episode status updates automatically as cuts are submitted and reviewed"
                  >
                    <span className="truncate text-[#EDEDED]">{prettyStatus(ep.status as string)}</span>
                    <Lock className="w-3.5 h-3.5 text-[#606066] shrink-0" strokeWidth={1.5} />
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Deadline</label>
                <input
                  type="date"
                  disabled={!isProducer}
                  value={ep.edit_deadline ? String(ep.edit_deadline).slice(0, 10) : ''}
                  onChange={(e) => updateEpisodePatch({ edit_deadline: e.target.value ? new Date(e.target.value).toISOString() : null })}
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] disabled:opacity-50"
                />
              </div>
            </div>
            <div>
              <label className="block text-[12px] text-[#A1A1A6] mb-1.5">Editing notes</label>
              <textarea
                rows={4}
                readOnly={!isProducer}
                defaultValue={String(ep.editing_instructions || '')}
                onBlur={(e) => {
                  if (isProducer && e.target.value !== ep.editing_instructions) {
                    updateEpisodePatch({ editing_instructions: e.target.value });
                  }
                }}
                className="w-full px-3 py-2.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] focus:outline-none focus:border-[rgba(237,237,237,0.28)] read-only:opacity-80 read-only:cursor-default"
              />
            </div>
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-3">
            <h2 className="text-[15px] font-medium text-[#EDEDED]">Deliverables</h2>
            <div className="space-y-2">
              {deliverables.map((d) => (
                <div key={d.id as string} className="p-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-2 text-[12px]">
                  <div>
                    <div className="font-medium text-[#EDEDED]">{d.title as string}</div>
                    <div className="text-[11px] text-[#85858B] mt-0.5">{prettyStatus(d.deliverable_type as string)} · {d.aspect_ratio as string}</div>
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

      {/* STAGE 02: FOOTAGE (Unified Handover + Upload + Media Files) */}
      {tab === 'footage' && (
        <div className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Handover Summary, Checklist & Single Primary Verification Action */}
          <div className="lg:col-span-6 hud-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-medium text-[#EDEDED] flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} /> Footage handover
                </h2>
                <p className="text-[12px] text-[#85858B] mt-0.5">
                  Upload or link raw footage on the right, then complete handover in one click
                </p>
              </div>
              {handover ? (
                <span className={`px-2.5 py-1 rounded-md border text-[11px] font-medium shrink-0 ${statusColor(handover.status as string)}`}>
                  {prettyStatus(handover.status as string)}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-md border border-[rgba(237,237,237,0.08)] bg-[#232325] text-[11px] text-[#85858B] shrink-0">
                  Not started
                </span>
              )}
            </div>

            <div>
              <label className="block text-[12px] text-[#A1A1A6] mb-1.5">Handover notes <span className="text-[#606066]">(optional)</span></label>
              <textarea
                rows={4}
                value={prodNotes}
                onChange={(e) => setProdNotes(e.target.value)}
                placeholder="Mic sync notes, camera settings, retakes..."
                className="w-full px-3 py-2.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
              />
            </div>

            {/* Toggle for Missing Footage */}
            <div className="space-y-2">
              <button
                type="button"
                role="switch"
                aria-checked={hasMissing}
                onClick={() => setHasMissing((v) => !v)}
                className={`w-full px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  hasMissing
                    ? 'bg-[#E5A93B]/10 border-[#E5A93B]/35 text-[#EDEDED]'
                    : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#A1A1A6] hover:border-[rgba(237,237,237,0.16)]'
                }`}
              >
                <span className="flex items-center gap-2 text-[12px] font-medium">
                  <AlertTriangle className={`w-3.5 h-3.5 ${hasMissing ? 'text-[#E5A93B]' : 'text-[#85858B]'}`} strokeWidth={1.5} />
                  Flag missing footage or audio
                </span>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                    hasMissing ? 'bg-[#E5A93B] justify-end' : 'bg-[#232325] justify-start'
                  }`}
                >
                  <span className={`w-4 h-4 rounded-full transition-transform ${hasMissing ? 'bg-[#0F0F10]' : 'bg-[#85858B]'}`} />
                </span>
              </button>

              {hasMissing && (
                <textarea
                  rows={2}
                  value={missingNotes}
                  onChange={(e) => setMissingNotes(e.target.value)}
                  placeholder="Describe which camera card or audio track is missing..."
                  className="w-full px-3 py-2.5 rounded-lg bg-[#141415] border border-[#E5A93B]/35 text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[#E5A93B]"
                />
              )}
            </div>

            {/* Unified Primary Action */}
            {canHandover && (
              <div className="pt-1 space-y-2">
                {isHandoverVerified && !hasMissing ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25">
                    <div className="flex items-center gap-2 text-[12px] text-[#EDEDED] font-medium">
                      <ShieldCheck className="w-4 h-4 text-[#4CC38A] shrink-0" strokeWidth={1.5} />
                      <span>Handover verified · {handoverFiles.length} file{handoverFiles.length === 1 ? '' : 's'} checked</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={handoverBusy}
                        onClick={saveHandoverNotes}
                        className="h-7 px-2.5 rounded-md btn-secondary text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        Save notes
                      </button>
                      <button
                        type="button"
                        disabled={handoverBusy}
                        onClick={reverifyHandover}
                        className="h-7 px-2.5 rounded-md btn-secondary text-[11px] text-[#4CC38A] cursor-pointer disabled:opacity-50"
                      >
                        Re-verify
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {hasMissing ? (
                      <button
                        type="button"
                        disabled={handoverBusy}
                        onClick={saveHandoverNotes}
                        className="flex-1 h-9 px-4 rounded-lg bg-[#E5A93B] hover:bg-[#ebb755] text-[#0F0F10] font-medium text-[13px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />
                        {handoverBusy ? 'Saving...' : 'Report missing footage'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={handoverBusy || handoverFiles.length === 0}
                        onClick={completeAndVerifyHandover}
                        className={`flex-1 h-9 px-4 rounded-lg font-medium text-[13px] inline-flex items-center justify-center gap-1.5 transition-colors ${
                          handoverFiles.length > 0
                            ? 'btn-primary cursor-pointer'
                            : 'bg-[#232325] text-[#606066] border border-[rgba(237,237,237,0.08)] cursor-not-allowed'
                        }`}
                      >
                        <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
                        {handoverBusy
                          ? 'Verifying files...'
                          : handoverFiles.length > 0
                            ? `Complete & verify handover (${handoverFiles.length} ${handoverFiles.length === 1 ? 'file' : 'files'})`
                            : 'Upload footage first to complete'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={handoverBusy}
                      onClick={saveHandoverNotes}
                      className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] cursor-pointer disabled:opacity-50"
                    >
                      Save notes
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Drag-and-Drop Multi-File Raw Footage Upload */}
          <div className="lg:col-span-6 hud-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Upload raw footage</h2>
              <span className="text-[11px] text-[#85858B] font-mono-tc">
                {handoverFiles.length} file{handoverFiles.length === 1 ? '' : 's'} attached
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">File type</label>
                <Select
                  value={uploadRole}
                  onChange={setUploadRole}
                  className="w-full"
                  options={[
                    { value: 'raw_camera', label: 'Raw footage' },
                    { value: 'audio', label: 'Raw audio' },
                    { value: 'screen_recording', label: 'Screen recording' },
                    { value: 'graphics', label: 'Graphics / assets' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Camera / source</label>
                {!customCamMode ? (
                  <Select
                    value={camSource}
                    onChange={(v) => {
                      if (v === '__custom__') {
                        setCustomCamMode(true);
                        setCamSource('');
                      } else {
                        setCamSource(v);
                      }
                    }}
                    placeholder="Choose..."
                    className="w-full"
                    options={[
                      { value: '', label: 'Choose...' },
                      { value: 'CAM-A', label: 'CAM-A (Main)' },
                      { value: 'CAM-B', label: 'CAM-B (Second angle)' },
                      { value: 'CAM-C', label: 'CAM-C (Third angle)' },
                      { value: 'Wide', label: 'Wide / master shot' },
                      { value: 'Close-Up', label: 'Close-up' },
                      { value: 'Host', label: 'Host camera' },
                      { value: 'Guest', label: 'Guest camera' },
                      { value: 'Lav-1', label: 'Lav mic / audio' },
                      { value: 'Screen', label: 'Screen recording' },
                      { value: 'B-Roll', label: 'B-roll' },
                      { value: '__custom__', label: 'Custom (write your own)...' },
                    ]}
                  />
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      autoFocus
                      value={camSource}
                      onChange={(e) => setCamSource(e.target.value)}
                      placeholder="Write camera or source name..."
                      className="flex-1 h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.14)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCustomCamMode(false);
                        setCamSource('');
                      }}
                      className="h-9 px-2.5 rounded-lg btn-secondary text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer shrink-0"
                      title="Back to preset list"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={`block border border-dashed rounded-xl p-7 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-[#EDEDED]/50 bg-[#232325]'
                  : 'border-[rgba(237,237,237,0.14)] hover:border-[rgba(237,237,237,0.28)] bg-[#141415]'
              }`}
            >
              <input type="file" multiple onChange={handleFileUpload} className="hidden" disabled={Boolean(uploadingText)} />
              <Upload className="w-5 h-5 mx-auto mb-2 text-[#85858B]" strokeWidth={1.5} />
              <div className="text-[13px] font-medium text-[#EDEDED]">
                {uploadingText || (dragOver ? 'Drop raw files here to upload' : 'Drop raw footage here or click to browse')}
              </div>
              <div className="text-[11px] text-[#85858B] mt-1">
                Raw camera cards, audio tracks, or graphics · Final cuts upload in 03 Cuts & Review
              </div>
            </label>

            {/* Expandable option for large files already copied to NAS */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowLinkNas((v) => !v)}
                className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <FolderSymlink className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} />
                {showLinkNas ? 'Hide NAS file link' : 'Already copied to NAS? Link existing file path'}
              </button>
              {showLinkNas && (
                <form onSubmit={linkExistingNasFile} className="mt-2.5 flex gap-2 text-[12px]">
                  <input
                    value={nasRelPath}
                    onChange={(e) => setNasRelPath(e.target.value)}
                    placeholder={`${ep.nas_folder_path}/01 Raw Footage/CAM_A.mp4`}
                    className="flex-1 h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] font-mono-tc text-[11px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                  />
                  <button
                    type="submit"
                    disabled={linkingNas || !nasRelPath.trim()}
                    className="h-9 px-3.5 rounded-lg btn-primary text-[12px] cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {linkingNas ? 'Linking...' : 'Link file'}
                  </button>
                </form>
              )}
            </div>

            {/* Inline list of raw production files attached to this episode */}
            <div className="pt-3 border-t border-[rgba(237,237,237,0.08)] space-y-2">
              <div className="text-[12px] text-[#A1A1A6]">
                Raw footage & production files ({handoverFiles.length})
              </div>
              {handoverFiles.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.06)] text-center text-[12px] text-[#85858B]">
                  No raw footage uploaded yet. Add camera or audio files above to unlock verification and Clip factory.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {handoverFiles.map((m) => (
                    <div
                      key={m.id as string}
                      className="px-3 py-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-2 text-[12px]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {Boolean(m.width) ? (
                          <FileVideo className="w-3.5 h-3.5 text-[#85858B] shrink-0" strokeWidth={1.5} />
                        ) : (
                          <FileAudio className="w-3.5 h-3.5 text-[#85858B] shrink-0" strokeWidth={1.5} />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-[#EDEDED] truncate">{m.file_name as string}</div>
                          <div className="text-[11px] text-[#85858B] font-mono-tc">
                            {prettyStatus(m.asset_role as string)} · {formatBytes(m.file_size_bytes as number)}
                            {m.width ? ` · ${m.width}×${m.height}` : ''}
                            {m.camera_source ? ` · ${String(m.camera_source)}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] ${statusColor(m.verification_status as string)}`}>
                          {prettyStatus(m.verification_status as string)}
                        </span>
                        <a
                          href={`/api/media/${m.id}/stream?download=1`}
                          download={m.file_name as string}
                          className="p-1 text-[#85858B] hover:text-[#EDEDED] cursor-pointer transition-colors"
                          title={`Download ${m.file_name as string}`}
                        >
                          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </a>
                        {canHandover && (
                          <button
                            type="button"
                            onClick={() => unlinkMediaAsset(m.id as string, m.file_name as string)}
                            className="p-1 text-[#85858B] hover:text-[#E5484D] cursor-pointer transition-colors"
                            title="Remove from list (keeps file on disk)"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Raw Footage Management Table */}
        {handoverFiles.length > 0 && (
          <div className="hud-card p-5 space-y-3">
            <h3 className="text-[15px] font-medium text-[#EDEDED]">Raw footage, proxies & backups</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-[rgba(237,237,237,0.08)] text-[#85858B]">
                    <th className="py-2.5 text-left font-medium">File</th>
                    <th className="py-2.5 text-left font-medium">Type</th>
                    <th className="py-2.5 text-left font-medium">Details</th>
                    <th className="py-2.5 text-left font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {handoverFiles.map((m) => (
                    <tr key={m.id as string} className="border-b border-[rgba(237,237,237,0.06)]">
                      <td className="py-3 font-medium text-[#EDEDED]">{m.file_name as string}</td>
                      <td className="py-3 text-[#A1A1A6]">{prettyStatus(m.asset_role as string)}</td>
                      <td className="py-3 font-mono-tc text-[#85858B]">
                        {formatBytes(m.file_size_bytes as number)}{m.width ? ` · ${m.width}×${m.height}` : ''}
                      </td>
                      <td className="py-3">
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(m.verification_status as string)}`}>
                          {prettyStatus(m.verification_status as string)}
                        </span>
                      </td>
                      <td className="py-3 text-right space-x-1.5">
                        <a
                          href={`/api/media/${m.id}/stream?download=1`}
                          download={m.file_name as string}
                          className="h-7 px-2.5 rounded-md btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer align-middle"
                        >
                          <Download className="w-3 h-3 text-[#85858B]" strokeWidth={1.5} /> Download
                        </a>
                        {Boolean(m.width) && !m.proxy_asset_id && (
                          <button
                            onClick={async () => {
                              await api(`/api/media/${m.id}/proxy`, { method: 'POST' });
                              await flash('Proxy transcode queued');
                            }}
                            className="h-7 px-2.5 rounded-md btn-secondary text-[11px] cursor-pointer"
                          >
                            Make proxy
                          </button>
                        )}
                        {m.verification_status !== 'backed_up' && canHandover && (
                          <button
                            onClick={async () => {
                              await api(`/api/media/${m.id}/backup`, { method: 'PATCH' });
                              await flash('Backup verified');
                            }}
                            className="h-7 px-2.5 rounded-md btn-secondary text-[11px] text-[#4CC38A] cursor-pointer"
                          >
                            Confirm backup
                          </button>
                        )}
                        {canHandover && (
                          <button
                            onClick={() => unlinkMediaAsset(m.id as string, m.file_name as string)}
                            className="p-1.5 rounded-md text-[#85858B] hover:text-[#E5484D] hover:bg-[#E5484D]/10 align-middle cursor-pointer transition-colors"
                            title="Remove from episode list (keeps file on disk)"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </div>
      )}

      {/* TAB: VERSIONS */}
      {tab === 'versions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-3">
            <h2 className="text-[15px] font-medium text-[#EDEDED]">Uploaded cuts</h2>
            {versions.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[#85858B]">No cuts uploaded yet</div>
            ) : (
              versions.map((v) => (
                <div key={v.id as string} className="p-3.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tc text-[12px] font-medium text-[#EDEDED]">V{v.version_number as number}</span>
                      <span className="text-[13px] font-medium text-[#EDEDED]">{v.label as string}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(v.approval_status as string)}`}>
                        {prettyStatus(v.approval_status as string)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#85858B] mt-1">
                      {v.open_comments as number} open comments · By {(v.uploader_name as string) || 'Worker'}
                    </div>
                  </div>
                  <button
                    onClick={() => onNavigate({ page: 'reviews', deliverableId: v.deliverable_id as string, versionId: v.id as string })}
                    className="h-8 px-3.5 rounded-lg btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" strokeWidth={1.5} /> Review
                  </button>
                </div>
              ))
            )}
          </div>

          {canEdit && (
            <form onSubmit={submitNewVersion} className="lg:col-span-5 hud-card p-5 space-y-3.5 text-[12px]">
              <div>
                <h2 className="text-[15px] font-medium text-[#EDEDED] flex items-center gap-2">
                  <FileVideo className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} /> Upload & submit new cut
                </h2>
                <p className="text-[12px] text-[#85858B] mt-0.5">
                  Upload your edited export directly to start a timecoded review version
                </p>
              </div>

              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Deliverable</label>
                <Select
                  value={verDelId}
                  onChange={setVerDelId}
                  className="w-full"
                  options={deliverables.filter((d) => d.deliverable_type !== 'thumbnail').map((d) => ({ value: d.id as string, label: d.title as string }))}
                />
              </div>

              {!useExistingCutVideo ? (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setCutDragOver(true);
                  }}
                  onDragLeave={() => setCutDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setCutDragOver(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) {
                      setPendingCutFile(f);
                      setVerAssetId('');
                    }
                  }}
                  className={`block border border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${
                    cutDragOver
                      ? 'border-[#EDEDED]/50 bg-[#232325]'
                      : pendingCutFile
                        ? 'border-[#4CC38A]/45 bg-[#4CC38A]/5'
                        : 'border-[rgba(237,237,237,0.14)] hover:border-[rgba(237,237,237,0.28)] bg-[#141415]'
                  }`}
                >
                  <input
                    type="file"
                    accept="video/*"
                    className="hidden"
                    disabled={Boolean(cutBusyText)}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setPendingCutFile(f);
                        setVerAssetId('');
                      }
                      e.target.value = '';
                    }}
                  />
                  <Upload className={`w-5 h-5 mx-auto mb-1.5 ${pendingCutFile ? 'text-[#4CC38A]' : 'text-[#85858B]'}`} strokeWidth={1.5} />
                  {pendingCutFile ? (
                    <div className="space-y-0.5">
                      <div className="font-medium text-[#EDEDED] truncate px-2">{pendingCutFile.name}</div>
                      <div className="text-[11px] text-[#85858B] font-mono-tc">
                        {formatBytes(pendingCutFile.size)} · Click to swap file
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-[13px] font-medium text-[#EDEDED]">Drop edited MP4 / MOV cut here or click to browse</div>
                      <div className="text-[11px] text-[#85858B] mt-1">Uploads directly as master export and creates the next version</div>
                    </div>
                  )}
                </label>
              ) : (
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Existing episode video</label>
                  <Select
                    value={verAssetId}
                    onChange={(v) => {
                      setVerAssetId(v);
                      setPendingCutFile(null);
                    }}
                    className="w-full"
                    placeholder="Choose existing video..."
                    options={cutSelectableVideos.map((m) => ({
                      value: m.id as string,
                      label: `${m.file_name as string} (${prettyStatus(m.asset_role as string)})`,
                    }))}
                  />
                </div>
              )}

              {cutSelectableVideos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setUseExistingCutVideo((v) => !v);
                    setPendingCutFile(null);
                    setVerAssetId('');
                  }}
                  className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer transition-colors"
                >
                  {useExistingCutVideo ? '← Upload a new cut file instead' : 'Or pick an already-uploaded video from this episode'}
                </button>
              )}

              <textarea
                rows={2}
                value={verNotes}
                onChange={(e) => setVerNotes(e.target.value)}
                placeholder="What changed in this cut? (e.g. tightened intro, color grade, sound mix)"
                className="w-full px-3 py-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
              />
              <button
                type="submit"
                disabled={Boolean(cutBusyText) || (!pendingCutFile && !verAssetId)}
                className="w-full h-9 rounded-lg btn-primary disabled:bg-[#232325] disabled:text-[#606066] disabled:cursor-not-allowed text-[13px] cursor-pointer"
              >
                {cutBusyText || (pendingCutFile ? 'Upload & submit for review' : 'Submit for review')}
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB: CLIPS */}
      {tab === 'clips' && (
        <div className="hud-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-medium text-[#EDEDED] flex items-center gap-2">
              <Scissors className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} /> Episode clips
            </h2>
            <button onClick={() => onNavigate({ page: 'short-form' })} className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer transition-colors">
              Open clip factory →
            </button>
          </div>
          {clips.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[#85858B]">No clips generated yet</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {clips.map((c) => (
                <div key={c.id as string} className="p-3.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(c.status as string)}`}>{prettyStatus(c.status as string)}</span>
                    <span className="font-mono-tc text-[12px] font-medium text-[#EDEDED]">{c.quality_score as number}/99</span>
                  </div>
                  <div className="text-[13px] font-medium text-[#EDEDED]">{c.suggested_title as string}</div>
                  <button
                    onClick={() => onNavigate({ page: 'short-form', clipId: c.id as string })}
                    className="w-full h-8 rounded-lg btn-secondary text-[12px] cursor-pointer"
                  >
                    Open clip editor
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: PACKAGING & THUMBNAILS */}
      {tab === 'packaging' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-medium text-[#EDEDED]">Title, description & SEO</h2>
                <p className="text-[12px] text-[#85858B] mt-0.5">
                  Watches video frames, reads the transcript, and researches top YouTube titles for this topic
                </p>
              </div>
              <button
                type="button"
                disabled={generatingSeo || !hasVideo}
                title={hasVideo ? 'Watch video frames, analyze speech, and research top YouTube titles' : 'Upload a video first to generate video-grounded SEO'}
                onClick={generateAiSeo}
                className="h-8 px-3.5 rounded-lg btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                {generatingSeo ? 'Watching & researching...' : 'Generate SEO'}
              </button>
            </div>

            {seoGrounding && (
              <div className="px-3.5 py-3 rounded-lg border text-[12px] space-y-2 bg-[#4CC38A]/10 border-[#4CC38A]/25 text-[#EDEDED]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">
                      {seoGrounding.framesAnalyzed ? `Watched ${seoGrounding.framesAnalyzed} frames & analyzed ` : 'Video transcript analyzed: '}
                    </span>
                    {seoGrounding.wordCount.toLocaleString()} spoken words
                    {seoGrounding.videoFileName ? ` (${seoGrounding.videoFileName})` : ''}
                    {seoGrounding.transcribedOnDemand ? ' · Transcribed automatically' : ''}
                  </span>
                  {seoGrounding.detectedTopics.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {seoGrounding.detectedTopics.slice(0, 4).map((topic) => (
                        <span key={topic} className="px-2 py-0.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#A1A1A6]">
                          {topic}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {seoGrounding.visualSummary && (
                  <div className="text-[11px] text-[#A1A1A6] leading-relaxed">
                    <span className="text-[#EDEDED] font-medium">Seen in video:</span> {seoGrounding.visualSummary}
                  </div>
                )}
                {seoGrounding.youtubeBenchmarks && seoGrounding.youtubeBenchmarks.length > 0 && (
                  <details className="text-[11px] text-[#A1A1A6]">
                    <summary className="cursor-pointer hover:text-[#EDEDED]">
                      Researched {seoGrounding.youtubeBenchmarks.length} top YouTube videos in this niche
                    </summary>
                    <ul className="mt-1.5 space-y-1 pl-3 border-l border-[rgba(237,237,237,0.12)]">
                      {seoGrounding.youtubeBenchmarks.slice(0, 5).map((b, idx) => (
                        <li key={idx} className="flex items-center justify-between gap-2">
                          <span className="truncate text-[#EDEDED]">{b.title}</span>
                          <span className="font-mono-tc text-[10px] text-[#85858B] shrink-0">
                            {b.views >= 1_000_000 ? `${(b.views / 1_000_000).toFixed(1)}M` : `${Math.round(b.views / 1_000)}K`} views
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            <div className="space-y-3 text-[12px]">
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Primary title</label>
                <input
                  value={pkgTitle}
                  onChange={(e) => setPkgTitle(e.target.value)}
                  placeholder="YouTube / release title"
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
              </div>

              {pkgAltTitles.length > 0 && (
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Alternative title ideas (click to use)</label>
                  <div className="flex flex-wrap gap-1.5">
                    {pkgAltTitles.map((alt, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setPkgTitle(alt)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#141415] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-left text-[12px] text-[#EDEDED] cursor-pointer transition-colors"
                      >
                        {alt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Description</label>
                <textarea
                  rows={6}
                  value={pkgDesc}
                  onChange={(e) => setPkgDesc(e.target.value)}
                  placeholder="Episode description, chapters, links..."
                  className="w-full px-3 py-2.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] leading-relaxed focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Hashtags</label>
                  <input
                    value={pkgTags}
                    onChange={(e) => setPkgTags(e.target.value)}
                    placeholder="#BangOn, #TGIQ"
                    className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                  />
                </div>
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">SEO keywords</label>
                  <input
                    value={pkgKeywords}
                    onChange={(e) => setPkgKeywords(e.target.value)}
                    placeholder="football analysis, Premier League"
                    className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button onClick={() => savePackaging(false)} className="h-9 px-4 rounded-lg btn-secondary text-[13px] cursor-pointer">
                Save copy
              </button>
              <button
                type="button"
                onClick={() => {
                  const fullCopy = `${pkgTitle}\n\n${pkgDesc}\n\nTags: ${pkgKeywords}`;
                  navigator.clipboard.writeText(fullCopy);
                  setMsg('Copied title, description & tags to clipboard');
                  playTone('tick');
                }}
                className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ClipboardCopy className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Copy all
              </button>
              {isProducer && (
                <button onClick={() => savePackaging(true)} className="h-9 px-4 rounded-lg btn-primary text-[13px] cursor-pointer">
                  Approve packaging
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-4">
            <h2 className="text-[15px] font-medium text-[#EDEDED] flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} /> Thumbnails
            </h2>

            <div className="flex gap-2 text-[12px]">
              <input
                value={thumbLabel}
                onChange={(e) => setThumbLabel(e.target.value)}
                placeholder="Label (e.g. Option A)"
                className="flex-1 h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066]"
              />
              <label className="h-9 px-3.5 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <input type="file" accept="image/*" onChange={handleThumbnailUpload} className="hidden" disabled={thumbUploading} />
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} /> {thumbUploading ? 'Uploading...' : 'Upload'}
              </label>
            </div>

            {thumbnails.length === 0 ? (
              <div className="py-10 text-center text-[12px] text-[#85858B] border border-dashed border-[rgba(237,237,237,0.12)] rounded-xl bg-[#141415]">
                Upload your thumbnail options here to compare and approve
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {thumbnails.map((th) => (
                  <div key={th.id as string} className={`p-3 rounded-lg bg-[#141415] border ${th.is_selected ? 'border-[#4CC38A]/60' : 'border-[rgba(237,237,237,0.08)]'}`}>
                    {Boolean(th.image_url) && (
                      <img src={th.image_url as string} alt={th.label as string} className="w-full aspect-video object-cover rounded-md mb-2.5 bg-[#0F0F10]" />
                    )}
                    <div className="flex items-center justify-between gap-1 text-[12px] mb-2">
                      <span className="font-medium text-[#EDEDED] truncate">{th.label as string}</span>
                      <button
                        onClick={async () => {
                          await api(`/api/thumbnails/${th.id}`, { method: 'DELETE' });
                          await flash('Thumbnail removed', 'tick');
                        }}
                        className="p-1 text-[#85858B] hover:text-[#E5484D] cursor-pointer transition-colors"
                        title="Delete thumbnail"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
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
                          className="h-6 px-2.5 rounded-md btn-secondary text-[11px] text-[#4CC38A] cursor-pointer"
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
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Releases</h2>
              <button onClick={() => onNavigate({ page: 'publishing' })} className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer transition-colors">
                Publishing calendar →
              </button>
            </div>
            {publications.length === 0 ? (
              <div className="py-6 text-[13px] text-[#85858B]">Not scheduled yet</div>
            ) : (
              publications.map((p) => (
                <div key={p.id as string} className="p-3.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] text-[12px] space-y-1">
                  <div className="flex justify-between">
                    <span className="font-medium text-[#EDEDED]">{p.title as string}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] ${statusColor(p.status as string)}`}>{prettyStatus(p.status as string)}</span>
                  </div>
                  <div className="text-[#85858B]">{p.account_name as string}</div>
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-6 hud-card p-5 space-y-2.5">
            <h2 className="text-[15px] font-medium text-[#EDEDED]">History</h2>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {activity.map((a) => (
                <div key={a.id as string} className="text-[12px] pb-2 border-b border-[rgba(237,237,237,0.06)]">
                  <div className="text-[#EDEDED]">{a.summary as string}</div>
                  <div className="text-[11px] text-[#85858B] mt-0.5">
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

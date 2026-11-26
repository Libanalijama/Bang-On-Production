import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Kanban,
  List,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { api, formatBytes, prettyStatus, statusColor } from '../lib/api';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface LevelProfile {
  level: number;
  rankTitle: string;
  accentColor: string;
  totalXp: number;
  nextLevelXp: number;
  inLevelXp: number;
  xpToNext: number;
  progressPct: number;
  primaryRole?: string;
  breakdown?: Array<{ label: string; count: number; xp: number }>;
}

interface Props {
  user: AuthUser;
  onNavigate: (next: RouteState) => void;
  onLevelLoaded?: (lvl: { level: number; rankTitle: string; accentColor: string }) => void;
  refreshTick: number;
}

interface DashboardData {
  kpis: Record<string, number>;
  attention: Array<{ id: string; severity: string; category: string; title: string; subtitle: string; link: string }>;
  showProgress: Array<{
    id: string;
    title: string;
    short_name: string;
    brand_color: string;
    episodeCount: number;
    approvedCount: number;
    publishedCount: number;
    completionPct: number;
  }>;
  episodes: Array<{
    id: string;
    code: string;
    title: string;
    status: string;
    edit_deadline: string | null;
    show_id?: string;
    show_title: string;
    show_short_name: string;
    brand_color: string;
    editor_name: string | null;
    progress: { percent: number; clipsApproved: number; clipsTotal: number };
  }>;
  myTasks: Array<{
    id: string;
    episode_id: string;
    episode_code: string;
    title: string;
    status: string;
    priority: string;
    brand_color: string;
  }>;
  recentUploads: Array<{
    id: string;
    episode_id: string;
    episode_code: string;
    file_name: string;
    asset_role: string;
    file_size_bytes: number;
    verification_status: string;
    brand_color: string;
  }>;
  readyToSchedule: Array<{
    deliverable_id: string;
    episode_id: string;
    episode_code: string;
    title: string;
    deliverable_type: string;
    brand_color: string;
  }>;
  gamification: {
    objectives: Array<{
      id: string;
      scope: string;
      title: string;
      current_value: number;
      target_value: number;
      progress_pct: number;
      completed: boolean;
    }>;
    streaks: { currentWeeklyStreak: number; longestWeeklyStreak: number; totalPublishedPosts: number };
    achievements: Array<{ id: string; title: string; description: string; tier: string }>;
    leveling?: { personal: LevelProfile; studio: LevelProfile };
  };
  activeJobs: Array<{ id: string; job_type: string; status: string; progress_pct: number; progress_stage: string; episode_code: string | null }>;
}

const KANBAN_COLS = [
  { key: 'ingest', label: 'Footage', statuses: ['footage_pending', 'footage_received', 'awaiting_assignment'] },
  { key: 'edit', label: 'Editing', statuses: ['assigned', 'editing', 'revisions_required'] },
  { key: 'review', label: 'Review', statuses: ['awaiting_review'] },
  { key: 'ready', label: 'Approved', statuses: ['approved', 'ready_to_publish', 'scheduled'] },
  { key: 'published', label: 'Published', statuses: ['published'] },
];

/**
 * Tactile Matte-Anodized Studio Rank Pass — quiet metallic graphite craft
 * with real DB-verified XP progression and expandable ledger.
 */
function StudioRankPass({
  label,
  profile,
  secondaryProfile,
  secondaryLabel,
}: {
  label: string;
  profile: LevelProfile;
  secondaryProfile?: LevelProfile;
  secondaryLabel?: string;
}) {
  const [tab, setTab] = useState<'primary' | 'secondary'>('primary');
  const [showLog, setShowLog] = useState(false);

  const active = tab === 'secondary' && secondaryProfile ? secondaryProfile : profile;
  const activeLabel = tab === 'secondary' && secondaryLabel ? secondaryLabel : label;

  return (
    <div className="studio-pass p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-[#85858B]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#E5484D]" />
            <span className="truncate">{activeLabel}</span>
          </div>
          <div className="mt-2">
            <div className="text-[28px] font-medium leading-none text-[#EDEDED] font-display whitespace-nowrap">
              Level {active.level}
            </div>
            <div className="text-[13px] text-[#A1A1A6] mt-1">{active.rankTitle}</div>
          </div>
        </div>
        {secondaryProfile && (
          <div className="flex rounded-[8px] bg-[#0F0F10] border border-white/[0.08] p-0.5 text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setTab('primary')}
              className={`px-2 py-1 rounded-[6px] cursor-pointer transition-colors ${
                tab === 'primary' ? 'bg-[#232325] text-[#EDEDED] font-medium' : 'text-[#85858B] hover:text-[#A1A1A6]'
              }`}
            >
              Personal
            </button>
            <button
              type="button"
              onClick={() => setTab('secondary')}
              className={`px-2 py-1 rounded-[6px] cursor-pointer transition-colors ${
                tab === 'secondary' ? 'bg-[#232325] text-[#EDEDED] font-medium' : 'text-[#85858B] hover:text-[#A1A1A6]'
              }`}
            >
              Studio
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between font-mono-tc text-[12px]">
          <span className="text-[#EDEDED]">{active.totalXp.toLocaleString()} XP</span>
          <span className="text-[#85858B]">{active.xpToNext.toLocaleString()} to Lv. {active.level + 1}</span>
        </div>
        <div className="h-1.5 rounded-full bg-[#0F0F10] overflow-hidden border border-white/[0.06]">
          <div
            className="h-full rounded-full bg-[#EDEDED]"
            style={{ width: `${Math.max(3, active.progressPct)}%`, transition: 'width 360ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </div>
        <div className="flex items-center justify-between text-[12px] text-[#85858B]">
          <span className="font-mono-tc">{active.progressPct}% complete</span>
          {active.breakdown && active.breakdown.length > 0 && (
            <button
              type="button"
              onClick={() => setShowLog((v) => !v)}
              className="text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer transition-colors"
            >
              {showLog ? 'Hide XP log' : 'XP breakdown'}
            </button>
          )}
        </div>
      </div>

      {showLog && active.breakdown && active.breakdown.length > 0 && (
        <div className="pt-3 border-t border-white/[0.08] space-y-1.5">
          {active.breakdown.map((b) => (
            <div key={b.label} className="flex items-center justify-between text-[12px]">
              <span className="text-[#A1A1A6]">
                {b.label} <span className="text-[#85858B] font-mono-tc">×{b.count}</span>
              </span>
              <span className="font-mono-tc text-[#4CC38A]">+{b.xp}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Crafted Hero Visual Moment — Multi-Show Production Progress Chart.
 * Quiet graphite grid + crisp mono axes + rich show brand colors representing genuine DB progress.
 */
function ShowReadinessChart({
  shows,
  episodes,
  onSelectShow,
}: {
  shows: DashboardData['showProgress'];
  episodes: DashboardData['episodes'];
  onSelectShow: (showId: string) => void;
}) {
  const [hoveredShowId, setHoveredShowId] = useState<string | null>(null);

  const stageLabels = ['Setup', 'Footage', 'Editing', 'Review', 'Approved', 'Published'];
  const stageStatusRank = (status: string): number => {
    if (status === 'published') return 5;
    if (['approved', 'ready_to_publish', 'scheduled'].includes(status)) return 4;
    if (['awaiting_review'].includes(status)) return 3;
    if (['assigned', 'editing', 'revisions_required'].includes(status)) return 2;
    if (['footage_received', 'awaiting_assignment'].includes(status)) return 1;
    return 0;
  };

  // Compute genuine cumulative readiness per show across the 6 pipeline stages
  const series = useMemo(() => {
    return shows.map((sh) => {
      const showEps = episodes.filter((e) => e.show_title === sh.title || e.show_id === sh.id);
      const count = showEps.length;
      const pts = stageLabels.map((_, stageIdx) => {
        if (count === 0) return 0;
        const reached = showEps.filter((e) => stageStatusRank(e.status) >= stageIdx).length;
        return Math.round((reached / count) * 100);
      });
      return { show: sh, points: pts, epCount: count };
    });
  }, [shows, episodes]);

  const avgNetworkPct =
    shows.length > 0 ? Math.round(shows.reduce((sum, s) => sum + s.completionPct, 0) / shows.length) : 0;

  // SVG coordinates
  const W = 640;
  const H = 220;
  const padL = 38;
  const padR = 18;
  const padT = 14;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xFor = (i: number) => padL + (i / (stageLabels.length - 1)) * plotW;
  const yFor = (val: number) => padT + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  function smoothPath(pts: number[]): string {
    const coords = pts.map((v, i) => ({ x: xFor(i), y: yFor(v) }));
    if (coords.length < 2) return '';
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  }

  return (
    <div className="studio-card p-6 flex flex-col justify-between gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[13px] text-[#A1A1A6]">Network readiness</div>
          <div className="flex items-baseline gap-3 mt-1.5">
            <span className="text-[32px] font-medium leading-none text-[#EDEDED] font-display">
              {avgNetworkPct}%
            </span>
            <span className="text-[13px] text-[#85858B]">
              across {shows.length} {shows.length === 1 ? 'show' : 'shows'} and {episodes.length}{' '}
              {episodes.length === 1 ? 'episode' : 'episodes'}
            </span>
          </div>
        </div>
        <div className="text-[12px] font-mono-tc text-[#85858B]">Stage funnel</div>
      </div>

      {/* Crisp SVG Pipeline Chart — one rich color moment on quiet graphite grid */}
      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[220px]" role="img" aria-label="Show pipeline completion chart">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="rgba(237,237,237,0.06)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="#85858B"
                  fontSize="10"
                  fontFamily="Geist Mono, monospace"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {stageLabels.map((lbl, i) => (
            <text
              key={lbl}
              x={xFor(i)}
              y={H - 8}
              textAnchor={i === 0 ? 'start' : i === stageLabels.length - 1 ? 'end' : 'middle'}
              fill="#85858B"
              fontSize="10"
              fontFamily="Geist Mono, monospace"
            >
              {lbl}
            </text>
          ))}

          {series.map(({ show, points }, sIdx) => {
            const isDimmed = hoveredShowId !== null && hoveredShowId !== show.id;
            const isActive = hoveredShowId === show.id;
            // Tiny 1.5px visual vertical separation only when curves overlap at 0/100 so every show remains distinct
            const offset = (sIdx - (series.length - 1) / 2) * 0.9;
            const adjPts = points.map((v) => Math.max(0, Math.min(100, v + offset)));
            return (
              <g
                key={show.id}
                onMouseEnter={() => setHoveredShowId(show.id)}
                onMouseLeave={() => setHoveredShowId(null)}
                onClick={() => onSelectShow(show.id)}
                className="cursor-pointer"
                style={{ opacity: isDimmed ? 0.2 : 1, transition: 'opacity 160ms cubic-bezier(0.22, 1, 0.36, 1)' }}
              >
                <path
                  d={smoothPath(adjPts)}
                  fill="none"
                  stroke={show.brand_color}
                  strokeWidth={isActive ? 2.5 : 1.75}
                  strokeLinecap="round"
                />
                {adjPts.map((v, i) => (
                  <circle
                    key={i}
                    cx={xFor(i)}
                    cy={yFor(v)}
                    r={isActive ? 3.5 : 2}
                    fill={show.brand_color}
                  />
                ))}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Ranked Show Legend Rows — click any show to open its filtered episodes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-white/[0.08]">
        {shows.map((sp) => {
          const isHovered = hoveredShowId === sp.id;
          return (
            <button
              key={sp.id}
              type="button"
              onMouseEnter={() => setHoveredShowId(sp.id)}
              onMouseLeave={() => setHoveredShowId(null)}
              onClick={() => onSelectShow(sp.id)}
              className={`px-3 py-2 rounded-[8px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                isHovered ? 'bg-[#232325]' : 'hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: sp.brand_color }} />
                <span className="text-[13px] text-[#EDEDED] truncate">{sp.title}</span>
              </span>
              <span className="font-mono-tc text-[12px] text-[#A1A1A6] shrink-0">
                {sp.completionPct}%
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DashboardPage({ user, onNavigate, onLevelLoaded, refreshTick }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('kanban');
  const [showAllKpis, setShowAllKpis] = useState(false);

  const isProducer = hasRole(user, ['admin', 'producer']);
  const isEditorOnly = !isProducer && user.roles.includes('editor');
  const isCameraOnly = !isProducer && !isEditorOnly && user.roles.includes('camera_crew');
  const isPublisherOnly = !isProducer && !isEditorOnly && !isCameraOnly && user.roles.includes('publisher');
  const isReviewerOnly = !isProducer && !isEditorOnly && !isCameraOnly && !isPublisherOnly && user.roles.includes('reviewer');

  const monthLabel = useMemo(
    () => new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
    []
  );

  async function load() {
    const res = await api<DashboardData>('/api/dashboard');
    setData(res);
    if (res.gamification.leveling?.personal && onLevelLoaded) {
      const p = res.gamification.leveling.personal;
      onLevelLoaded({ level: p.level, rankTitle: p.rankTitle, accentColor: p.accentColor });
    }
  }

  useEffect(() => {
    load();
  }, [refreshTick]);

  function openLink(link: string) {
    if (link.startsWith('/episodes/')) {
      const [pathPart, qs] = link.split('?');
      const episodeId = pathPart.replace('/episodes/', '');
      const tab = new URLSearchParams(qs || '').get('tab') || 'overview';
      onNavigate({ page: 'episodes', episodeId, episodeTab: tab });
    } else if (link.startsWith('/reviews')) {
      const params = new URLSearchParams(link.split('?')[1] || '');
      onNavigate({
        page: 'reviews',
        deliverableId: params.get('deliverableId') || undefined,
        versionId: params.get('versionId') || undefined,
      });
    } else if (link.startsWith('/short-form')) {
      onNavigate({ page: 'short-form' });
    } else {
      onNavigate({ page: 'episodes' });
    }
  }

  if (!data) return <div className="p-8 text-[13px] text-[#85858B]">Loading studio</div>;

  const personalLvl = data.gamification.leveling?.personal;
  const studioLvl = data.gamification.leveling?.studio;

  // =========================================================================
  // ROLE VIEW 1: CAMERA CREW
  // =========================================================================
  if (isCameraOnly) {
    const awaitingFootage = data.episodes.filter((e) => e.status === 'footage_pending' || e.status === 'footage_received');
    return (
      <div className="space-y-6 max-w-[1280px] mx-auto page-enter">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">
              Camera crew <span className="text-[#85858B] font-normal">{monthLabel}</span>
            </h1>
            <p className="text-[13px] text-[#A1A1A6] mt-1">Upload raw footage, verify checksums, and confirm backups</p>
          </div>
          <button type="button" onClick={load} className="h-9 w-9 btn-secondary inline-flex items-center justify-center cursor-pointer" title="Refresh">
            <RefreshCw className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 studio-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Waiting for footage</h2>
              <span className="font-mono-tc text-[12px] text-[#85858B]">{awaitingFootage.length}</span>
            </div>
            {awaitingFootage.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#85858B]">
                All filmed episodes have verified footage handed over
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {awaitingFootage.map((ep) => (
                  <div key={ep.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ep.brand_color }} />
                        <span className="font-mono-tc text-[12px] text-[#85858B]">{ep.code}</span>
                        <span className="text-[14px] font-medium text-[#EDEDED] truncate">{ep.title}</span>
                      </div>
                      <div className="text-[12px] text-[#85858B] mt-0.5 pl-4">{ep.show_title}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id, episodeTab: 'footage' })}
                      className="h-8 px-3 btn-primary text-[12px] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" strokeWidth={1.5} /> Upload footage
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 space-y-5">
            {personalLvl && <StudioRankPass label={`${user.name} · Camera crew`} profile={personalLvl} />}
            <div className="studio-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-medium text-[#EDEDED]">Recent uploads</h2>
                <button type="button" onClick={() => onNavigate({ page: 'media' })} className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer">
                  Media library
                </button>
              </div>
              {data.recentUploads.length === 0 ? (
                <div className="py-6 text-center text-[12px] text-[#85858B]">No files uploaded yet</div>
              ) : (
                <div className="space-y-2">
                  {data.recentUploads.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-2 text-[12px] py-1.5 border-b border-white/[0.05] last:border-0">
                      <div className="min-w-0">
                        <div className="text-[#EDEDED] truncate">{u.file_name}</div>
                        <div className="text-[11px] text-[#85858B] font-mono-tc">
                          {u.episode_code} · {formatBytes(u.file_size_bytes)}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-[5px] border text-[11px] shrink-0 ${statusColor(u.verification_status)}`}>
                        {prettyStatus(u.verification_status)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ROLE VIEW 2: EDITOR BAY
  // =========================================================================
  if (isEditorOnly) {
    const revisions = data.episodes.filter((e) => e.status === 'revisions_required');
    const activeEdits = data.episodes.filter((e) => !['published', 'archived'].includes(e.status));
    return (
      <div className="space-y-6 max-w-[1280px] mx-auto page-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">
              Editing bay <span className="text-[#85858B] font-normal">{user.name}</span>
            </h1>
            <p className="text-[13px] text-[#A1A1A6] mt-1">Assigned episodes, producer feedback, and cut uploads</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => onNavigate({ page: 'reviews' })} className="h-9 px-3.5 btn-secondary text-[13px] cursor-pointer">
              Reviews
            </button>
            <button type="button" onClick={() => onNavigate({ page: 'short-form' })} className="h-9 px-3.5 btn-primary text-[13px] cursor-pointer">
              Clip factory
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 studio-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Assigned episodes</h2>
              <span className="font-mono-tc text-[12px] text-[#85858B]">
                {activeEdits.length}{revisions.length > 0 ? ` · ${revisions.length} revisions` : ''}
              </span>
            </div>
            {activeEdits.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#85858B]">No episodes assigned right now</div>
            ) : (
              <div className="space-y-3">
                {activeEdits.map((ep) => (
                  <div key={ep.id} className="p-4 rounded-[10px] bg-[#141415] border border-white/[0.07] space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ep.brand_color }} />
                          <span className="font-mono-tc text-[12px] text-[#85858B]">{ep.code}</span>
                          <span className="text-[14px] font-medium text-[#EDEDED] truncate">{ep.title}</span>
                        </div>
                        <div className="text-[12px] text-[#85858B] mt-0.5 pl-4">{ep.show_title}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-[5px] border text-[11px] shrink-0 ${statusColor(ep.status)}`}>
                        {prettyStatus(ep.status)}
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-[#232325] overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${ep.progress.percent}%`, backgroundColor: ep.brand_color }} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id, episodeTab: 'versions' })}
                        className="h-8 px-3 btn-primary text-[12px] cursor-pointer"
                      >
                        Upload cut
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id, episodeTab: 'footage' })}
                        className="h-8 px-3 btn-secondary text-[12px] cursor-pointer"
                      >
                        Raw footage
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'reviews' })}
                        className="h-8 px-3 btn-secondary text-[12px] cursor-pointer"
                      >
                        Feedback notes
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 space-y-5">
            {personalLvl && <StudioRankPass label={`${user.name} · Editor rank`} profile={personalLvl} />}
            <div className="studio-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-medium text-[#EDEDED]">Open tasks</h2>
                <button type="button" onClick={() => onNavigate({ page: 'tasks' })} className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer">
                  All tasks
                </button>
              </div>
              {data.myTasks.length === 0 ? (
                <div className="py-6 text-center text-[12px] text-[#85858B]">No open tasks</div>
              ) : (
                <div className="space-y-1.5">
                  {data.myTasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onNavigate({ page: 'episodes', episodeId: t.episode_id })}
                      className="w-full text-left p-2.5 rounded-[8px] hover:bg-[#232325] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] text-[#EDEDED] truncate">{t.title}</div>
                        <div className="text-[11px] text-[#85858B] font-mono-tc mt-0.5">{t.episode_code} · {t.priority}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#85858B] shrink-0" strokeWidth={1.5} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ROLE VIEW 3: PUBLISHER
  // =========================================================================
  if (isPublisherOnly) {
    return (
      <div className="space-y-6 max-w-[1280px] mx-auto page-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">
              Publishing <span className="text-[#85858B] font-normal">{monthLabel}</span>
            </h1>
            <p className="text-[13px] text-[#A1A1A6] mt-1">
              Approved cuts ready to schedule · {data.gamification.streaks.currentWeeklyStreak} wk streak
            </p>
          </div>
          <button type="button" onClick={() => onNavigate({ page: 'publishing' })} className="h-9 px-4 btn-primary text-[13px] cursor-pointer">
            Publishing calendar
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 studio-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Approved & ready to schedule</h2>
              <span className="font-mono-tc text-[12px] text-[#85858B]">{data.readyToSchedule.length}</span>
            </div>
            {data.readyToSchedule.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#85858B]">Everything approved is already scheduled or live</div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {data.readyToSchedule.map((r) => (
                  <div key={r.deliverable_id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: r.brand_color }} />
                        <span className="font-mono-tc text-[12px] text-[#85858B]">{r.episode_code}</span>
                        <span className="text-[14px] font-medium text-[#EDEDED] truncate">{r.title}</span>
                      </div>
                      <div className="text-[12px] text-[#85858B] mt-0.5 pl-4">{prettyStatus(r.deliverable_type)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'publishing' })}
                      className="h-8 px-3 btn-primary text-[12px] shrink-0 cursor-pointer"
                    >
                      Schedule
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="lg:col-span-4">
            {personalLvl && <StudioRankPass label={`${user.name} · Distribution rank`} profile={personalLvl} />}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ROLE VIEW 4: REVIEWER
  // =========================================================================
  if (isReviewerOnly) {
    const reviewItems = data.attention.filter((a) => a.category === 'Review' || a.category === 'Clip Factory');
    return (
      <div className="space-y-6 max-w-[1200px] mx-auto page-enter">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">
            Review desk <span className="text-[#85858B] font-normal">{monthLabel}</span>
          </h1>
          <p className="text-[13px] text-[#A1A1A6] mt-1">Submitted cuts and vertical clips waiting for notes</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 studio-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-[#EDEDED]">Waiting for feedback</h2>
              <span className="font-mono-tc text-[12px] text-[#85858B]">{reviewItems.length}</span>
            </div>
            {reviewItems.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#85858B]">All submitted cuts have been reviewed</div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {reviewItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openLink(item.link)}
                    className="w-full text-left py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4 hover:opacity-90 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[#EDEDED] truncate">{item.title}</div>
                      <div className="text-[12px] text-[#85858B] mt-0.5">{item.category} · {item.subtitle}</div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#85858B] shrink-0" strokeWidth={1.5} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="lg:col-span-4">
            {personalLvl && <StudioRankPass label={`${user.name} · Reviewer rank`} profile={personalLvl} />}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // FULL PRODUCER / ADMIN STUDIO OVERVIEW (Unslopped Graphite Control Room!)
  // =========================================================================
  const k = data.kpis;
  const headlineKpis = [
    {
      label: 'Active episodes',
      value: k.totalActiveEpisodes,
      meta: `Across ${data.showProgress.length} shows`,
      tone: 'text-[#85858B]',
      target: { page: 'episodes' as const },
    },
    {
      label: 'Awaiting review',
      value: k.awaitingReview,
      meta: k.awaitingReview > 0 ? 'Waiting for sign-off' : 'Queue clear',
      tone: k.awaitingReview > 0 ? 'text-[#E5A93B]' : 'text-[#4CC38A]',
      target: { page: 'reviews' as const },
    },
    {
      label: 'Clips to review',
      value: k.clipsAwaitingReview,
      meta: k.clipsAwaitingReview > 0 ? 'Ready in Clip factory' : 'None pending',
      tone: 'text-[#85858B]',
      target: { page: 'short-form' as const },
    },
    {
      label: 'Approved & ready',
      value: k.approvedEpisodes,
      meta: k.upcomingReleases > 0 ? `${k.upcomingReleases} scheduled` : 'Cleared for release',
      tone: k.approvedEpisodes > 0 ? 'text-[#4CC38A]' : 'text-[#85858B]',
      target: { page: 'publishing' as const },
    },
  ];

  const extraKpis = [
    { label: 'Awaiting handover', value: k.footageAwaitingHandover, target: { page: 'episodes' as const } },
    { label: 'Needs editor', value: k.awaitingEditorAssignment, target: { page: 'episodes' as const } },
    { label: 'In editing', value: k.currentlyEditing, target: { page: 'editing' as const } },
    { label: 'Revisions needed', value: k.requiringRevisions, target: { page: 'reviews' as const } },
    { label: 'Upcoming releases', value: k.upcomingReleases, target: { page: 'publishing' as const } },
    { label: 'Overdue tasks', value: k.overdueTasks, target: { page: 'tasks' as const } },
    { label: 'Failed worker jobs', value: k.failedProcessingJobs, target: { page: 'short-form' as const } },
    { label: 'Failed publishes', value: k.failedPublishingJobs, target: { page: 'publishing' as const } },
  ];

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto page-enter">
      {/* Calm Header — exact Unslop weight-500 period headline + quiet meta */}
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">
            Dashboard <span className="text-[#85858B] font-normal">{monthLabel}</span>
          </h1>
        </div>

        <div className="flex items-center gap-4 text-[13px] text-[#A1A1A6]">
          <span className="font-mono-tc">
            <span className="text-[#EDEDED]">{data.gamification.streaks.currentWeeklyStreak}</span> wk streak
          </span>
          <span className="text-white/15">·</span>
          <span className="font-mono-tc">
            <span className="text-[#EDEDED]">{data.gamification.achievements.length}</span> milestones
          </span>
          <button
            type="button"
            onClick={load}
            className="h-8 w-8 btn-secondary inline-flex items-center justify-center cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#A1A1A6]" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* 4 Clean Number-First Stat Cards (Zero decorative icons, zero rainbow borders!) */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {headlineKpis.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onNavigate(c.target)}
              className="studio-card studio-card-hover p-5 text-left cursor-pointer"
            >
              <div className="text-[13px] text-[#A1A1A6]">{c.label}</div>
              <div className="font-display text-[32px] font-medium leading-none text-[#EDEDED] mt-2.5">
                {c.value}
              </div>
              <div className={`text-[12px] mt-2.5 ${c.tone}`}>{c.meta}</div>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowAllKpis((v) => !v)}
          className="text-[12px] text-[#85858B] hover:text-[#EDEDED] inline-flex items-center gap-1 cursor-pointer transition-colors"
        >
          {showAllKpis ? <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.5} /> : <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />}
          {showAllKpis ? 'Hide detailed metrics' : 'Show all 12 metrics'}
        </button>

        {showAllKpis && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 dropdown-pop">
            {extraKpis.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => onNavigate(c.target)}
                className="studio-card studio-card-hover px-4 py-3 text-left flex items-center justify-between cursor-pointer"
              >
                <span className="text-[12px] text-[#A1A1A6]">{c.label}</span>
                <span className="font-mono-tc text-[15px] font-medium text-[#EDEDED]">{c.value}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Active Worker Strip (Only when real processing jobs are running) */}
      {data.activeJobs.length > 0 && (
        <div className="studio-card p-5 space-y-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-medium text-[#EDEDED] inline-flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#E5484D]" />
              Processing in Clip factory ({data.activeJobs.length})
            </span>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'short-form' })}
              className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer transition-colors"
            >
              Open Clip factory
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.activeJobs.map((j) => (
              <div key={j.id} className="p-3 rounded-[10px] bg-[#141415] border border-white/[0.06]">
                <div className="flex justify-between text-[12px] mb-2">
                  <span className="text-[#EDEDED]">{prettyStatus(j.job_type)}</span>
                  <span className="font-mono-tc text-[#A1A1A6]">{j.progress_pct}%</span>
                </div>
                <div className="h-1 rounded-full bg-[#232325] overflow-hidden">
                  <div className="h-full rounded-full progress-active-bar" style={{ width: `${Math.max(4, j.progress_pct)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* THE TWO HERO MOMENTS: Show Pipeline Chart (8 cols) + Tactile Studio Rank Pass & Goals (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8">
          <ShowReadinessChart
            shows={data.showProgress}
            episodes={data.episodes}
            onSelectShow={(showId) => onNavigate({ page: 'episodes', showId })}
          />
        </div>

        <div className="xl:col-span-4 flex flex-col gap-5">
          {personalLvl && (
            <StudioRankPass
              label={`${user.name} · Personal rank`}
              profile={personalLvl}
              secondaryProfile={studioLvl}
              secondaryLabel="Bang On · Studio level"
            />
          )}

          <div className="studio-card p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="text-[14px] font-medium text-[#EDEDED]">Monthly goals</div>
              <div className="space-y-3">
                {data.gamification.objectives.slice(0, 4).map((obj) => (
                  <div key={obj.id} className="text-[12px]">
                    <div className="flex items-start justify-between gap-2 text-[#A1A1A6] mb-1.5">
                      <span className="leading-snug">{obj.title}</span>
                      <span className="font-mono-tc text-[#85858B] shrink-0">
                        {obj.current_value}/{obj.target_value}
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-[#232325] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${obj.completed ? 'bg-[#4CC38A]' : 'bg-[#EDEDED]'}`}
                        style={{ width: `${obj.progress_pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {data.gamification.achievements.length > 0 && (
              <div className="pt-3 border-t border-white/[0.08]">
                <div className="text-[12px] text-[#85858B] mb-2">Unlocked milestones</div>
                <div className="flex flex-wrap gap-1.5">
                  {data.gamification.achievements.slice(0, 6).map((a) => (
                    <span
                      key={a.id}
                      title={a.description}
                      className="px-2 py-0.5 rounded-[5px] bg-[#232325] border border-white/[0.08] text-[11px] text-[#EDEDED]"
                    >
                      {a.title}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Needs Attention + Episode Pipeline Board */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-4 studio-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[15px] font-medium text-[#EDEDED]">Needs attention</h2>
            <span className="font-mono-tc text-[12px] text-[#85858B]">{data.attention.length}</span>
          </div>
          {data.attention.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[#85858B]">
              <CheckCircle2 className="w-5 h-5 text-[#4CC38A] mx-auto mb-2" strokeWidth={1.5} />
              Everything is up to date
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] max-h-[340px] overflow-y-auto pr-1">
              {data.attention.slice(0, 8).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openLink(item.link)}
                  className="w-full text-left py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 group cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] text-[#EDEDED] group-hover:text-white truncate">{item.title}</div>
                    <div className="text-[12px] text-[#85858B] truncate mt-0.5">
                      {item.category} · {item.subtitle}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#85858B] group-hover:text-[#EDEDED] shrink-0 transition-colors" strokeWidth={1.5} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="xl:col-span-8 studio-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[15px] font-medium text-[#EDEDED]">Episode pipeline</h2>
            <div className="flex items-center gap-0.5 bg-[#141415] p-0.5 rounded-[8px] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`h-7 px-2.5 rounded-[6px] text-[12px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  viewMode === 'kanban' ? 'bg-[#232325] text-[#EDEDED] font-medium' : 'text-[#85858B] hover:text-[#EDEDED]'
                }`}
              >
                <Kanban className="w-3.5 h-3.5" strokeWidth={1.5} /> Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`h-7 px-2.5 rounded-[6px] text-[12px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  viewMode === 'list' ? 'bg-[#232325] text-[#EDEDED] font-medium' : 'text-[#85858B] hover:text-[#EDEDED]'
                }`}
              >
                <List className="w-3.5 h-3.5" strokeWidth={1.5} /> List
              </button>
            </div>
          </div>

          {viewMode === 'kanban' ? (
            <div className="overflow-x-auto pb-1">
              <div className="grid grid-cols-[repeat(5,minmax(168px,1fr))] gap-3">
              {KANBAN_COLS.map((col) => {
                const colEps = data.episodes.filter((e) => col.statuses.includes(e.status));
                return (
                  <div key={col.key} className="rounded-[10px] bg-[#141415] border border-white/[0.06] p-3 min-h-[220px]">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-[12px] text-[#A1A1A6] whitespace-nowrap">{col.label}</span>
                      <span className="text-[11px] font-mono-tc text-[#85858B]">{colEps.length}</span>
                    </div>
                    <div className="space-y-2">
                      {colEps.map((ep) => (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id })}
                          className="w-full text-left p-3 rounded-[8px] bg-[#19191B] hover:bg-[#232325] border border-white/[0.07] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-1.5 text-[11px] font-mono-tc text-[#85858B]">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: ep.brand_color }} />
                              <span className="truncate">{ep.code}</span>
                            </span>
                            <span className="shrink-0">{ep.progress.percent}%</span>
                          </div>
                          <div className="text-[12px] font-medium text-[#EDEDED] line-clamp-2 mt-1.5 leading-snug">
                            {ep.title}
                          </div>
                          <div className="mt-2.5 h-1 rounded-full bg-[#232325] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${ep.progress.percent}%`, backgroundColor: ep.brand_color }}
                            />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[12px] text-[#85858B]">
                    <th className="py-2.5 text-left font-normal">Episode</th>
                    <th className="py-2.5 text-left font-normal">Editor</th>
                    <th className="py-2.5 text-left font-normal">Status</th>
                    <th className="py-2.5 text-right font-normal">Progress</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {data.episodes.map((ep) => (
                    <tr
                      key={ep.id}
                      onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id })}
                      className="hover:bg-[#232325]/60 cursor-pointer transition-colors"
                    >
                      <td className="py-3 font-medium text-[#EDEDED]">
                        <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ backgroundColor: ep.brand_color }} />
                        <span className="font-mono-tc text-[12px] text-[#85858B] mr-2">{ep.code}</span>
                        {ep.title}
                      </td>
                      <td className="py-3 text-[#A1A1A6]">{ep.editor_name || 'Unassigned'}</td>
                      <td className="py-3">
                        <span className={`px-2 py-0.5 rounded-[5px] border text-[11px] ${statusColor(ep.status)}`}>
                          {prettyStatus(ep.status)}
                        </span>
                      </td>
                      <td className="py-3 text-right font-mono-tc text-[#A1A1A6]">{ep.progress.percent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Flame,
  Kanban,
  List,
  RefreshCw,
  Target,
  Trophy,
} from 'lucide-react';
import { api, prettyStatus, statusColor } from '../lib/api';
import type { RouteState } from '../lib/types';

interface Props {
  onNavigate: (next: RouteState) => void;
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
    show_title: string;
    show_short_name: string;
    brand_color: string;
    editor_name: string | null;
    progress: { percent: number; clipsApproved: number; clipsTotal: number };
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
    records: {
      topViewedPost: { deliverable_title: string; views: number; show_title: string } | null;
      highestRatedApprovedClip: { suggested_title: string; quality_score: number; episode_code: string } | null;
    };
    achievements: Array<{ id: string; title: string; description: string; tier: string }>;
  };
  activeJobs: Array<{ id: string; job_type: string; status: string; progress_pct: number; progress_stage: string; episode_code: string | null }>;
  recentActivity: Array<{ id: string; summary: string; actor_name: string | null; created_at: string }>;
}

const KANBAN_COLS = [
  { key: 'ingest', label: 'Footage & Setup', statuses: ['footage_pending', 'footage_received', 'awaiting_assignment'] },
  { key: 'edit', label: 'Editing', statuses: ['assigned', 'editing', 'revisions_required'] },
  { key: 'review', label: 'In Review', statuses: ['awaiting_review'] },
  { key: 'ready', label: 'Approved & Scheduled', statuses: ['approved', 'ready_to_publish', 'scheduled'] },
  { key: 'published', label: 'Published', statuses: ['published'] },
];

export function DashboardPage({ onNavigate, refreshTick }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('kanban');
  const [showAllKpis, setShowAllKpis] = useState(false);

  async function load() {
    const res = await api<DashboardData>('/api/dashboard');
    setData(res);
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

  if (!data) return <div className="p-8 text-sm text-slate-400">Loading dashboard...</div>;

  const k = data.kpis;
  const headlineKpis = [
    { label: 'Active Episodes', value: k.totalActiveEpisodes, accent: '#38BDF8', target: { page: 'episodes' as const } },
    { label: 'Awaiting Review', value: k.awaitingReview, accent: '#F59E0B', target: { page: 'reviews' as const } },
    { label: 'Clips to Review', value: k.clipsAwaitingReview, accent: '#8B5CF6', target: { page: 'short-form' as const } },
    { label: 'Approved & Ready', value: k.approvedEpisodes, accent: '#10B981', target: { page: 'publishing' as const } },
  ];

  const extraKpis = [
    { label: 'Awaiting Handover', value: k.footageAwaitingHandover, target: { page: 'episodes' as const } },
    { label: 'Needs Editor', value: k.awaitingEditorAssignment, target: { page: 'episodes' as const } },
    { label: 'In Editing', value: k.currentlyEditing, target: { page: 'editing' as const } },
    { label: 'Revisions Needed', value: k.requiringRevisions, target: { page: 'reviews' as const } },
    { label: 'Upcoming Releases', value: k.upcomingReleases, target: { page: 'publishing' as const } },
    { label: 'Overdue Tasks', value: k.overdueTasks, target: { page: 'tasks' as const } },
    { label: 'Failed Worker Jobs', value: k.failedProcessingJobs, target: { page: 'short-form' as const } },
    { label: 'Failed Publishes', value: k.failedPublishingJobs, target: { page: 'publishing' as const } },
  ];

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto">
      {/* Calm Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">Dashboard</h1>
          <p className="text-xs text-slate-400 mt-0.5">Live post-production status across all Bang On shows</p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="px-3.5 py-2 rounded-xl bg-[#101726] border border-white/[0.08] flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" />
            <span className="text-xs text-slate-300">
              <strong className="text-white font-display">{data.gamification.streaks.currentWeeklyStreak} wk</strong> streak
            </span>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-[#101726] border border-white/[0.08] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-emerald-400" />
            <span className="text-xs text-slate-300">
              <strong className="text-white font-display">{data.gamification.achievements.length}</strong> milestones
            </span>
          </div>
          <button
            onClick={load}
            className="p-2 rounded-xl bg-[#101726] hover:bg-[#172135] border border-white/[0.08] text-slate-300 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 4 Clean Primary KPIs + Expandable Full 12-Metric Breakdown */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {headlineKpis.map((c) => (
            <button
              key={c.label}
              onClick={() => onNavigate(c.target)}
              className="hud-card hud-card-interactive p-5 text-left cursor-pointer"
              style={{ borderTopColor: c.accent, borderTopWidth: '2px' }}
            >
              <div className="text-xs text-slate-400 font-medium">{c.label}</div>
              <div className="font-display text-3xl font-bold text-white mt-1.5">{c.value}</div>
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowAllKpis((v) => !v)}
          className="text-xs text-slate-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
        >
          {showAllKpis ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showAllKpis ? 'Hide detailed metrics' : 'Show all 12 production metrics'}
        </button>

        {showAllKpis && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 dropdown-pop">
            {extraKpis.map((c) => (
              <button
                key={c.label}
                onClick={() => onNavigate(c.target)}
                className="hud-card hud-card-interactive px-4 py-3 text-left flex items-center justify-between cursor-pointer"
              >
                <span className="text-xs text-slate-400">{c.label}</span>
                <span className="font-display text-lg font-bold text-white">{c.value}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Worker Strip (only visible when real jobs run) */}
      {data.activeJobs.length > 0 && (
        <div className="hud-card p-4 border-l-2 border-l-violet-400">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold text-violet-300 flex items-center gap-2">
              <Cpu className="w-4 h-4" /> Processing in Clip Factory ({data.activeJobs.length})
            </span>
            <button onClick={() => onNavigate({ page: 'short-form' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
              View Pipeline →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.activeJobs.map((j) => (
              <div key={j.id} className="p-3 rounded-xl bg-[#0B111E] border border-white/[0.06]">
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-white font-medium">{prettyStatus(j.job_type)}</span>
                  <span className="font-mono-tc text-sky-300">{j.progress_pct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full progress-active-shimmer" style={{ width: `${Math.max(5, j.progress_pct)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attention + Show Progress + Objectives */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 hud-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-white">Needs Your Attention</h2>
            <span className="text-xs text-slate-400">{data.attention.length}</span>
          </div>
          {data.attention.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto mb-2" />
              Everything is up to date.
            </div>
          ) : (
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {data.attention.slice(0, 8).map((item) => (
                <button
                  key={item.id}
                  onClick={() => openLink(item.link)}
                  className="w-full text-left p-3 rounded-xl bg-[#0B111E] hover:bg-[#141F34] border border-white/[0.06] flex items-center justify-between gap-3 cursor-pointer transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">{item.title}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{item.category} · {item.subtitle}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="xl:col-span-4 hud-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-white">Show Readiness</h2>
            <button onClick={() => onNavigate({ page: 'shows' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
              All Shows
            </button>
          </div>
          <div className="space-y-3">
            {data.showProgress.map((sp) => (
              <div
                key={sp.id}
                onClick={() => onNavigate({ page: 'episodes' })}
                className="p-3 rounded-xl bg-[#0B111E] hover:bg-[#141F34] border border-white/[0.06] cursor-pointer transition"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: sp.brand_color }} />
                    <span className="text-xs font-medium text-white truncate">{sp.title}</span>
                  </div>
                  <span className="font-mono-tc text-xs font-semibold" style={{ color: sp.brand_color }}>
                    {sp.completionPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-500" style={{ width: `${sp.completionPct}%`, backgroundColor: sp.brand_color }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-3 hud-card p-5 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2 mb-3">
              <Target className="w-4 h-4 text-emerald-400" /> Goals
            </h2>
            <div className="space-y-3">
              {data.gamification.objectives.slice(0, 4).map((obj) => (
                <div key={obj.id} className="text-xs">
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span className="truncate pr-2">{obj.title}</span>
                    <span className="font-mono-tc text-slate-400 shrink-0">{obj.current_value}/{obj.target_value}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${obj.completed ? 'bg-emerald-400' : 'bg-sky-400'}`}
                      style={{ width: `${obj.progress_pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.07]">
            <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5 mb-2">
              <Award className="w-3.5 h-3.5" /> Milestones
            </h3>
            {data.gamification.achievements.length === 0 ? (
              <p className="text-xs text-slate-500">Milestones unlock automatically as episodes are verified, approved, and published.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {data.gamification.achievements.map((a) => (
                  <span key={a.id} title={a.description} className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-[11px] font-medium text-amber-200">
                    ★ {a.title}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Episode Board */}
      <div className="hud-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-base font-semibold text-white">Episode Board</h2>
          <div className="flex items-center gap-1 bg-[#0B111E] p-1 rounded-lg border border-white/[0.07]">
            <button
              onClick={() => setViewMode('kanban')}
              className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer ${
                viewMode === 'kanban' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" /> Board
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer ${
                viewMode === 'list' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" /> List
            </button>
          </div>
        </div>

        {viewMode === 'kanban' ? (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {KANBAN_COLS.map((col) => {
              const colEps = data.episodes.filter((e) => col.statuses.includes(e.status));
              return (
                <div key={col.key} className="rounded-xl bg-[#0B111E] border border-white/[0.06] p-3 min-h-[200px]">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-medium text-slate-300">{col.label}</span>
                    <span className="text-[11px] font-mono-tc text-slate-500">{colEps.length}</span>
                  </div>
                  <div className="space-y-2.5">
                    {colEps.map((ep) => (
                      <button
                        key={ep.id}
                        onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id })}
                        className="w-full text-left p-3 rounded-xl bg-[#121A2B] hover:bg-[#19243B] border border-white/[0.06] transition cursor-pointer"
                        style={{ borderLeftColor: ep.brand_color, borderLeftWidth: '3px' }}
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-mono-tc">{ep.code}</span>
                          <span>{ep.progress.percent}%</span>
                        </div>
                        <div className="text-xs font-medium text-white line-clamp-2 mt-1">{ep.title}</div>
                        <div className="mt-2.5 h-1 rounded-full bg-slate-800 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${ep.progress.percent}%`, backgroundColor: ep.brand_color }} />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-slate-400">
                  <th className="py-2.5 text-left font-medium">Episode</th>
                  <th className="py-2.5 text-left font-medium">Editor</th>
                  <th className="py-2.5 text-left font-medium">Status</th>
                  <th className="py-2.5 text-right font-medium">Progress</th>
                </tr>
              </thead>
              <tbody>
                {data.episodes.map((ep) => (
                  <tr
                    key={ep.id}
                    onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id })}
                    className="border-b border-white/[0.05] hover:bg-white/[0.03] cursor-pointer"
                  >
                    <td className="py-3 font-medium text-white">
                      <span className="inline-block w-2 h-2 rounded-full mr-2" style={{ backgroundColor: ep.brand_color }} />
                      <span className="font-mono-tc text-slate-400 mr-2">{ep.code}</span>
                      {ep.title}
                    </td>
                    <td className="py-3 text-slate-300">{ep.editor_name || 'Unassigned'}</td>
                    <td className="py-3">
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(ep.status)}`}>{prettyStatus(ep.status)}</span>
                    </td>
                    <td className="py-3 text-right font-mono-tc text-slate-300">{ep.progress.percent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

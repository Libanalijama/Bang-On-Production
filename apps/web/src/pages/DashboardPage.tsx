import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Kanban,
  List,
  RefreshCw,
  Scissors,
  Target,
  Trophy,
  Tv,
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
    logo_path: string | null;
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
    streaks: { currentWeeklyStreak: number; longestWeeklyStreak: number; totalPublishedPosts: number; lastPublishedAt: string | null };
    records: {
      topViewedPost: { deliverable_title: string; views: number; show_title: string } | null;
      highestCtrPost: { deliverable_title: string; ctr_pct: number } | null;
      highestRatedApprovedClip: { suggested_title: string; quality_score: number; episode_code: string } | null;
    };
    achievements: Array<{ id: string; code: string; title: string; description: string; tier: string; unlocked_at: string }>;
  };
  activeJobs: Array<{ id: string; job_type: string; status: string; progress_pct: number; progress_stage: string; episode_code: string | null }>;
  recentActivity: Array<{ id: string; summary: string; actor_name: string | null; actor_color: string | null; created_at: string; episode_id: string | null }>;
}

const KANBAN_COLS = [
  { key: 'ingest', label: 'Handover & Ingest', statuses: ['footage_pending', 'footage_received', 'awaiting_assignment'] },
  { key: 'edit', label: 'In Editing', statuses: ['assigned', 'editing', 'revisions_required'] },
  { key: 'review', label: 'Awaiting Review', statuses: ['awaiting_review'] },
  { key: 'ready', label: 'Approved & Scheduled', statuses: ['approved', 'ready_to_publish', 'scheduled'] },
  { key: 'published', label: 'Published', statuses: ['published'] },
];

export function DashboardPage({ onNavigate, refreshTick }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('kanban');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await api<DashboardData>('/api/dashboard');
      setData(res);
    } finally {
      setLoading(false);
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

  if (loading && !data) {
    return <div className="p-8 text-sm text-slate-400">Loading Network Command Deck...</div>;
  }
  if (!data) return null;

  const k = data.kpis;
  const kpiCards = [
    { label: 'Active Episodes', value: k.totalActiveEpisodes, accent: '#38BDF8', target: { page: 'episodes' as const } },
    { label: 'Awaiting Handover', value: k.footageAwaitingHandover, accent: '#6366F1', target: { page: 'episodes' as const } },
    { label: 'Awaiting Assignment', value: k.awaitingEditorAssignment, accent: '#F59E0B', target: { page: 'episodes' as const } },
    { label: 'In Editing', value: k.currentlyEditing, accent: '#38BDF8', target: { page: 'editing' as const } },
    { label: 'Awaiting Review', value: k.awaitingReview, accent: '#F59E0B', target: { page: 'reviews' as const } },
    { label: 'Revisions Required', value: k.requiringRevisions, accent: '#F43F5E', target: { page: 'reviews' as const } },
    { label: 'Approved Episodes', value: k.approvedEpisodes, accent: '#10B981', target: { page: 'episodes' as const } },
    { label: 'Clips Awaiting Review', value: k.clipsAwaitingReview, accent: '#8B5CF6', target: { page: 'short-form' as const } },
    { label: 'Upcoming Releases', value: k.upcomingReleases, accent: '#10B981', target: { page: 'publishing' as const } },
    { label: 'Overdue Tasks', value: k.overdueTasks, accent: k.overdueTasks > 0 ? '#F43F5E' : '#64748B', target: { page: 'tasks' as const } },
    { label: 'Failed Worker Jobs', value: k.failedProcessingJobs, accent: k.failedProcessingJobs > 0 ? '#F43F5E' : '#64748B', target: { page: 'short-form' as const } },
    { label: 'Failed Publishes', value: k.failedPublishingJobs, accent: k.failedPublishingJobs > 0 ? '#F43F5E' : '#64748B', target: { page: 'publishing' as const } },
  ];

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Manager Command Header */}
      <div className="hud-card p-4 border-t-2 border-t-sky-400 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-display uppercase tracking-[0.2em] text-sky-400 font-bold">
            Bang On Entertainment · Network Operations Command
          </div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight mt-0.5">
            Post-Production Control Deck
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-3.5 py-2 rounded-lg bg-[#070A12] border border-amber-500/30 flex items-center gap-2.5">
            <Flame className="w-5 h-5 text-amber-400" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Publish Streak</div>
              <div className="font-display font-bold text-base text-white">
                {data.gamification.streaks.currentWeeklyStreak} wk
                <span className="text-[11px] font-normal text-slate-400 ml-1">
                  ({data.gamification.streaks.totalPublishedPosts} live)
                </span>
              </div>
            </div>
          </div>

          <div className="px-3.5 py-2 rounded-lg bg-[#070A12] border border-emerald-500/30 flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-emerald-400" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Milestones</div>
              <div className="font-display font-bold text-base text-white">
                {data.gamification.achievements.length} Unlocked
              </div>
            </div>
          </div>

          <button
            onClick={load}
            className="px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* 12 Real-Data KPI Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {kpiCards.map((card) => (
          <button
            key={card.label}
            onClick={() => onNavigate(card.target)}
            className="hud-card hud-card-interactive p-3 text-left cursor-pointer relative overflow-hidden"
            style={{ borderTopColor: card.accent, borderTopWidth: '2px' }}
          >
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold truncate">{card.label}</div>
            <div className="font-display text-2xl font-bold text-white mt-1">{card.value}</div>
          </button>
        ))}
      </div>

      {/* Active AI / Worker Pipeline Strip (only shown when real jobs are active!) */}
      {data.activeJobs.length > 0 && (
        <div className="hud-card p-3.5 border-l-2 border-l-violet-400">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-display font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
              <Cpu className="w-4 h-4" /> Active Worker & Clip Factory Jobs ({data.activeJobs.length})
            </span>
            <button onClick={() => onNavigate({ page: 'short-form' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
              Open Clip Factory →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {data.activeJobs.map((j) => (
              <div key={j.id} className="p-2.5 rounded-lg bg-[#070A12] border border-slate-800">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-white">
                    {j.episode_code ? `${j.episode_code} · ` : ''}
                    {prettyStatus(j.job_type)}
                  </span>
                  <span className="font-mono-tc text-sky-300">{j.progress_pct}% · {j.progress_stage}</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      j.status === 'running' ? 'progress-active-shimmer' : 'bg-sky-400'
                    }`}
                    style={{ width: `${Math.max(4, j.progress_pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main 3-Column Tactical Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Needs Your Attention Queue */}
        <div className="xl:col-span-5 hud-card p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" /> Needs Your Attention
            </h2>
            <span className="text-[11px] font-mono-tc text-slate-400">{data.attention.length} items</span>
          </div>
          {data.attention.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-slate-400">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mb-2" />
              All current queues are clear. Create an episode or hand over footage to start the next cycle.
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto max-h-[340px] pr-1">
              {data.attention.map((item) => (
                <button
                  key={item.id}
                  onClick={() => openLink(item.link)}
                  className="w-full text-left p-3 rounded-lg bg-[#0A101D] hover:bg-[#141E33] border border-slate-800/90 hover:border-sky-500/40 transition flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-display uppercase font-bold ${
                          item.severity === 'critical'
                            ? 'bg-rose-500/20 text-rose-300'
                            : item.severity === 'warning'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {item.category}
                      </span>
                      <span className="text-xs font-semibold text-white truncate">{item.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{item.subtitle}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Show & Season Readiness (Football Manager Squad View) */}
        <div className="xl:col-span-4 hud-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Tv className="w-4 h-4 text-sky-400" /> Show Readiness
            </h2>
            <button onClick={() => onNavigate({ page: 'shows' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
              Manage Shows
            </button>
          </div>
          <div className="space-y-3">
            {data.showProgress.map((sp) => (
              <div
                key={sp.id}
                onClick={() => onNavigate({ page: 'episodes' })}
                className="p-2.5 rounded-lg bg-[#0A101D] border border-slate-800 hover:border-slate-600 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: sp.brand_color }} />
                    <span className="text-xs font-semibold text-white truncate">{sp.title}</span>
                  </div>
                  <span className="font-mono-tc text-xs font-bold" style={{ color: sp.brand_color }}>
                    {sp.completionPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-1.5">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${sp.completionPct}%`, backgroundColor: sp.brand_color }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono-tc">
                  <span>{sp.episodeCount} episodes</span>
                  <span>{sp.approvedCount} approved · {sp.publishedCount} published</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Objectives, Achievements & Records */}
        <div className="xl:col-span-3 hud-card p-4 flex flex-col gap-4">
          <div>
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2 mb-2.5">
              <Target className="w-4 h-4 text-emerald-400" /> Production Objectives
            </h2>
            <div className="space-y-2.5">
              {data.gamification.objectives.map((obj) => (
                <div key={obj.id} className="text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-slate-300 truncate pr-2">{obj.title}</span>
                    <span className="font-mono-tc text-slate-200 shrink-0">
                      {obj.current_value}/{obj.target_value}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        obj.completed ? 'bg-emerald-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${obj.progress_pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5 mb-2">
              <Award className="w-3.5 h-3.5" /> Network Achievements & Records
            </h3>
            {data.gamification.achievements.length === 0 ? (
              <div className="text-[11px] text-slate-500">
                Verify a footage handover, approve a cut, or render & approve a Clip Factory clip to unlock real production milestones.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {data.gamification.achievements.map((a) => (
                  <span
                    key={a.id}
                    title={a.description}
                    className="px-2 py-1 rounded bg-amber-500/15 border border-amber-500/35 text-[11px] font-display font-semibold text-amber-200"
                  >
                    ★ {a.title}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-2.5 text-[11px] text-slate-400 space-y-1">
              <div>
                Top Clip Score:{' '}
                <span className="text-white font-mono-tc">
                  {data.gamification.records.highestRatedApprovedClip
                    ? `${data.gamification.records.highestRatedApprovedClip.quality_score}/99 (${data.gamification.records.highestRatedApprovedClip.episode_code})`
                    : 'No approved clips yet'}
                </span>
              </div>
              <div>
                Top Published Views:{' '}
                <span className="text-white font-mono-tc">
                  {data.gamification.records.topViewedPost
                    ? `${data.gamification.records.topViewedPost.views.toLocaleString()} (${data.gamification.records.topViewedPost.show_title})`
                    : 'No analytics snapshots yet'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Episode Pipeline Board (Kanban / List Toggle) + Real-Time Activity Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-9 hud-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              Episode Production Board
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setViewMode('kanban')}
                className={`px-2.5 py-1 rounded text-xs flex items-center gap-1 cursor-pointer ${
                  viewMode === 'kanban' ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Kanban className="w-3.5 h-3.5" /> Kanban
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`px-2.5 py-1 rounded text-xs flex items-center gap-1 cursor-pointer ${
                  viewMode === 'list' ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40' : 'text-slate-400 hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" /> List
              </button>
            </div>
          </div>

          {viewMode === 'kanban' ? (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
              {KANBAN_COLS.map((col) => {
                const colEps = data.episodes.filter((e) => col.statuses.includes(e.status));
                return (
                  <div key={col.key} className="rounded-lg bg-[#080D18] border border-slate-800/80 p-2.5 min-h-[240px]">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-display uppercase tracking-wider font-bold text-slate-300">
                        {col.label}
                      </span>
                      <span className="text-[10px] font-mono-tc px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {colEps.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {colEps.map((ep) => (
                        <button
                          key={ep.id}
                          onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id })}
                          className="w-full text-left p-2.5 rounded-lg bg-[#121A2B] hover:bg-[#19243B] border border-slate-800 hover:border-sky-500/40 transition cursor-pointer"
                          style={{ borderLeftColor: ep.brand_color, borderLeftWidth: '3px' }}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono-tc text-slate-400">
                            <span>{ep.code}</span>
                            <span style={{ color: ep.brand_color }}>{ep.progress.percent}%</span>
                          </div>
                          <div className="text-xs font-semibold text-white line-clamp-2 mt-0.5">{ep.title}</div>
                          <div className="mt-2 h-1 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${ep.progress.percent}%`, backgroundColor: ep.brand_color }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                            <span className="truncate">{ep.editor_name || 'Unassigned'}</span>
                            <span className="flex items-center gap-0.5">
                              <Scissors className="w-2.5 h-2.5" /> {ep.progress.clipsApproved}/{ep.progress.clipsTotal}
                            </span>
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
                  <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 text-left">Episode</th>
                    <th className="py-2 text-left">Show</th>
                    <th className="py-2 text-left">Editor</th>
                    <th className="py-2 text-left">Status</th>
                    <th className="py-2 text-left">Readiness</th>
                    <th className="py-2 text-right">Deadline</th>
                  </tr>
                </thead>
                <tbody>
                  {data.episodes.map((ep) => (
                    <tr
                      key={ep.id}
                      onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id })}
                      className="border-b border-slate-800/60 hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-2.5 font-medium text-white">
                        <span className="font-mono-tc text-slate-400 mr-2">{ep.code}</span>
                        {ep.title}
                      </td>
                      <td className="py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ep.brand_color }} />
                          {ep.show_short_name}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-300">{ep.editor_name || 'Unassigned'}</td>
                      <td className="py-2.5">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusColor(ep.status)}`}>
                          {prettyStatus(ep.status)}
                        </span>
                      </td>
                      <td className="py-2.5 w-32">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${ep.progress.percent}%`, backgroundColor: ep.brand_color }}
                            />
                          </div>
                          <span className="font-mono-tc text-[10px] text-slate-300">{ep.progress.percent}%</span>
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-mono-tc text-slate-400">
                        {ep.edit_deadline ? new Date(ep.edit_deadline).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Real-Time Studio Activity Feed */}
        <div className="xl:col-span-3 hud-card p-4">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2 mb-3">
            <Clock className="w-4 h-4 text-sky-400" /> Live Activity Feed
          </h2>
          {data.recentActivity.length === 0 ? (
            <div className="text-xs text-slate-500 py-8 text-center">No studio events logged yet.</div>
          ) : (
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {data.recentActivity.map((act) => (
                <div key={act.id} className="text-xs pb-2 border-b border-slate-800/70 last:border-0">
                  <div className="text-slate-200">{act.summary}</div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-0.5">
                    <span>{act.actor_name || 'System'}</span>
                    <span className="font-mono-tc">{new Date(act.created_at).toLocaleTimeString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

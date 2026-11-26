import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Film,
  Flame,
  HardDrive,
  Kanban,
  List,
  RefreshCw,
  Scissors,
  Sparkles,
  Target,
  Trophy,
  Upload,
  Video,
  Zap,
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
  { key: 'ingest', label: 'Footage & Setup', statuses: ['footage_pending', 'footage_received', 'awaiting_assignment'] },
  { key: 'edit', label: 'Editing', statuses: ['assigned', 'editing', 'revisions_required'] },
  { key: 'review', label: 'In Review', statuses: ['awaiting_review'] },
  { key: 'ready', label: 'Approved & Scheduled', statuses: ['approved', 'ready_to_publish', 'scheduled'] },
  { key: 'published', label: 'Published', statuses: ['published'] },
];

function LevelCard({
  label,
  profile,
  compact = false,
}: {
  label: string;
  profile: LevelProfile;
  compact?: boolean;
}) {
  const [openBreakdown, setOpenBreakdown] = useState(false);

  return (
    <div
      className={`hud-card ${compact ? 'p-4' : 'p-5'} space-y-3`}
      style={{ borderTopColor: profile.accentColor, borderTopWidth: '3px' }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 font-display font-bold border"
            style={{
              backgroundColor: `${profile.accentColor}1E`,
              borderColor: `${profile.accentColor}55`,
              color: profile.accentColor,
            }}
          >
            <span className="text-[9px] leading-none uppercase opacity-80">LVL</span>
            <span className="text-lg leading-none mt-0.5">{profile.level}</span>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400">{label}</div>
            <div className="font-display font-bold text-base text-white truncate">{profile.rankTitle}</div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-mono-tc text-sm font-bold text-white flex items-center justify-end gap-1">
            <Zap className="w-3.5 h-3.5" style={{ color: profile.accentColor }} />
            {profile.totalXp.toLocaleString()} XP
          </div>
          <div className="text-[11px] text-slate-400 font-mono-tc">
            {profile.xpToNext.toLocaleString()} XP to LVL {profile.level + 1}
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <div className="h-2 rounded-full bg-[#080C15] overflow-hidden border border-white/[0.06]">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${Math.max(4, profile.progressPct)}%`, backgroundColor: profile.accentColor }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono-tc">
          <span>{profile.progressPct}% to next rank</span>
          {profile.breakdown && profile.breakdown.length > 0 && (
            <button
              type="button"
              onClick={() => setOpenBreakdown((v) => !v)}
              className="text-sky-400 hover:underline font-sans cursor-pointer"
            >
              {openBreakdown ? 'Hide XP log' : 'How XP was earned'}
            </button>
          )}
        </div>
      </div>

      {openBreakdown && profile.breakdown && profile.breakdown.length > 0 && (
        <div className="pt-2 border-t border-white/[0.06] grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
          {profile.breakdown.map((b) => (
            <div key={b.label} className="px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/[0.05] flex items-center justify-between gap-2">
              <span className="text-slate-300 truncate">{b.label} ({b.count})</span>
              <span className="font-mono-tc text-emerald-300 shrink-0">+{b.xp}</span>
            </div>
          ))}
        </div>
      )}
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

  if (!data) return <div className="p-8 text-sm text-slate-400">Loading workspace...</div>;

  const personalLvl = data.gamification.leveling?.personal;
  const studioLvl = data.gamification.leveling?.studio;

  // =========================================================================
  // ROLE VIEW 1: CAMERA CREW DASHBOARD (Clean, Focused Only on Footage Handover!)
  // =========================================================================
  if (isCameraOnly) {
    const awaitingFootage = data.episodes.filter((e) => e.status === 'footage_pending' || e.status === 'footage_received');
    return (
      <div className="space-y-6 max-w-[1200px] mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
              <Camera className="w-6 h-6 text-sky-400" /> Camera Crew Hub
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">Upload raw footage, verify files, and confirm backups</p>
          </div>
          <button onClick={load} className="p-2 rounded-xl bg-[#101726] border border-white/[0.08] text-slate-300 cursor-pointer">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {personalLvl && <LevelCard label={`${user.name} · Camera Crew Rank`} profile={personalLvl} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-sky-400" /> Waiting for Footage ({awaitingFootage.length})
              </h2>
            </div>
            {awaitingFootage.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto mb-2" />
                All filmed episodes have verified footage handed over.
              </div>
            ) : (
              <div className="space-y-2.5">
                {awaitingFootage.map((ep) => (
                  <div
                    key={ep.id}
                    className="p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.07] flex items-center justify-between gap-3"
                    style={{ borderLeftColor: ep.brand_color, borderLeftWidth: '3px' }}
                  >
                    <div className="min-w-0">
                      <div className="font-mono-tc text-xs font-bold" style={{ color: ep.brand_color }}>{ep.code}</div>
                      <div className="text-sm font-semibold text-white truncate">{ep.title}</div>
                      <div className="text-[11px] text-slate-400">{ep.show_title}</div>
                    </div>
                    <button
                      onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id, episodeTab: 'footage' })}
                      className="px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" /> Upload Footage
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-emerald-400" /> Recent Raw Uploads
              </h2>
              <button onClick={() => onNavigate({ page: 'media' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
                Media Library →
              </button>
            </div>
            {data.recentUploads.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">No raw files uploaded yet.</div>
            ) : (
              <div className="space-y-2">
                {data.recentUploads.map((u) => (
                  <div key={u.id} className="p-2.5 rounded-xl bg-[#0B111E] border border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-white truncate">{u.file_name}</div>
                      <div className="text-[10px] text-slate-400 font-mono-tc">
                        {u.episode_code} · {formatBytes(u.file_size_bytes)}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[10px] shrink-0 ${statusColor(u.verification_status)}`}>
                      {prettyStatus(u.verification_status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ROLE VIEW 2: EDITOR DASHBOARD (Focused ONLY on Assigned Edits, Revisions & Leveling!)
  // =========================================================================
  if (isEditorOnly) {
    const revisions = data.episodes.filter((e) => e.status === 'revisions_required');
    const activeEdits = data.episodes.filter((e) => !['published', 'archived'].includes(e.status));
    return (
      <div className="space-y-6 max-w-[1240px] mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
              <Film className="w-6 h-6 text-sky-400" /> Editor Bay — {user.name}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">Your assigned episodes, producer revisions, cuts, and XP rank</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate({ page: 'reviews' })}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Video className="w-3.5 h-3.5 text-amber-400" /> Open Reviews
            </button>
            <button
              onClick={() => onNavigate({ page: 'short-form' })}
              className="px-3.5 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-xs text-violet-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" /> Clip Factory
            </button>
          </div>
        </div>

        {personalLvl && <LevelCard label={`${user.name} · Editor Progression`} profile={personalLvl} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 hud-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">Your Assigned Episodes ({activeEdits.length})</h2>
              {revisions.length > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] font-medium">
                  {revisions.length} need revisions
                </span>
              )}
            </div>
            {activeEdits.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">No episodes assigned to you right now.</div>
            ) : (
              <div className="space-y-3">
                {activeEdits.map((ep) => (
                  <div
                    key={ep.id}
                    className="p-4 rounded-xl bg-[#0B111E] border border-white/[0.07] space-y-3"
                    style={{ borderLeftColor: ep.brand_color, borderLeftWidth: '3px' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono-tc text-xs font-bold" style={{ color: ep.brand_color }}>{ep.code}</span>
                        <h3 className="font-display font-semibold text-sm text-white mt-0.5">{ep.title}</h3>
                        <div className="text-[11px] text-slate-400">{ep.show_title}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(ep.status)}`}>
                        {prettyStatus(ep.status)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${ep.progress.percent}%`, backgroundColor: ep.brand_color }} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id, episodeTab: 'versions' })}
                        className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs cursor-pointer"
                      >
                        Upload New Cut
                      </button>
                      <button
                        onClick={() => onNavigate({ page: 'episodes', episodeId: ep.id, episodeTab: 'footage' })}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
                      >
                        Raw Footage
                      </button>
                      <button
                        onClick={() => onNavigate({ page: 'reviews' })}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
                      >
                        Feedback Notes
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 hud-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">Your Open Tasks ({data.myTasks.length})</h2>
              <button onClick={() => onNavigate({ page: 'tasks' })} className="text-xs text-sky-400 hover:underline cursor-pointer">
                All Tasks →
              </button>
            </div>
            {data.myTasks.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto mb-1.5" />
                No open tasks right now.
              </div>
            ) : (
              <div className="space-y-2">
                {data.myTasks.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => onNavigate({ page: 'episodes', episodeId: t.episode_id })}
                    className="w-full text-left p-3 rounded-xl bg-[#0B111E] hover:bg-[#141F34] border border-white/[0.06] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{t.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{t.episode_code} · Priority: {t.priority}</div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ROLE VIEW 3: CONTENT / PUBLISHER DASHBOARD (Approved Drops, Streak & Leveling!)
  // =========================================================================
  if (isPublisherOnly) {
    return (
      <div className="space-y-6 max-w-[1200px] mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
              <Calendar className="w-6 h-6 text-emerald-400" /> Publishing & Growth Hub
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">Approved cuts ready to package, schedule, and track</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="px-3 py-1.5 rounded-xl bg-[#101726] border border-white/[0.08] flex items-center gap-2 text-xs">
              <Flame className="w-4 h-4 text-amber-400" />
              <strong className="text-white">{data.gamification.streaks.currentWeeklyStreak} wk</strong> streak
            </div>
            <button
              onClick={() => onNavigate({ page: 'publishing' })}
              className="px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs cursor-pointer"
            >
              Open Publishing Calendar
            </button>
          </div>
        </div>

        {personalLvl && <LevelCard label={`${user.name} · Distribution Rank`} profile={personalLvl} />}

        <div className="hud-card p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Approved & Ready to Schedule ({data.readyToSchedule.length})</h2>
          {data.readyToSchedule.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">Everything approved is already scheduled or published.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.readyToSchedule.map((r) => (
                <div
                  key={r.deliverable_id}
                  className="p-3.5 rounded-xl bg-[#0B111E] border border-white/[0.07] flex items-center justify-between gap-3"
                  style={{ borderLeftColor: r.brand_color, borderLeftWidth: '3px' }}
                >
                  <div className="min-w-0">
                    <div className="font-mono-tc text-[11px]" style={{ color: r.brand_color }}>{r.episode_code}</div>
                    <div className="text-xs font-semibold text-white truncate">{r.title}</div>
                    <div className="text-[11px] text-slate-400">{prettyStatus(r.deliverable_type)}</div>
                  </div>
                  <button
                    onClick={() => onNavigate({ page: 'publishing' })}
                    className="px-3 py-1.5 rounded-lg bg-emerald-400 text-[#070A12] font-semibold text-xs shrink-0 cursor-pointer"
                  >
                    Schedule
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // ROLE VIEW 4: REVIEWER DASHBOARD (Focused ONLY on Cuts & Clips Waiting Review!)
  // =========================================================================
  if (isReviewerOnly) {
    const reviewItems = data.attention.filter((a) => a.category === 'Review' || a.category === 'Clip Factory');
    return (
      <div className="space-y-6 max-w-[1100px] mx-auto">
        <div>
          <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
            <Video className="w-6 h-6 text-amber-400" /> Review Desk
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">Cuts and short-form clips waiting for your timestamped feedback</p>
        </div>

        {personalLvl && <LevelCard label={`${user.name} · Reviewer Rank`} profile={personalLvl} />}

        <div className="hud-card p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-white">Ready for Your Feedback ({reviewItems.length})</h2>
          {reviewItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto mb-2" />
              All submitted cuts have been reviewed.
            </div>
          ) : (
            <div className="space-y-2">
              {reviewItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => openLink(item.link)}
                  className="w-full text-left p-3.5 rounded-xl bg-[#0B111E] hover:bg-[#141F34] border border-white/[0.06] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold text-white">{item.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{item.category} · {item.subtitle}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-sky-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // FULL PRODUCER / ADMIN COMMAND DASHBOARD (Liban — Sees Everything + Network & Personal Levels!)
  // =========================================================================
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

      {/* Real-Data Leveling Strip (Bang On Network Level + Your Personal Rank) */}
      {(studioLvl || personalLvl) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {studioLvl && <LevelCard label="Bang On Entertainment · Network Level" profile={studioLvl} compact />}
          {personalLvl && <LevelCard label={`${user.name} · Personal Studio Level`} profile={personalLvl} compact />}
        </div>
      )}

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
                onClick={() => onNavigate({ page: 'episodes', showId: sp.id })}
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

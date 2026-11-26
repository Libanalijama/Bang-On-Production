import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  Calendar,
  CheckSquare,
  Clapperboard,
  Film,
  HardDrive,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Scissors,
  Settings,
  Sparkles,
  Trophy,
  Tv,
  Users,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { hasRole, type AuthUser, type NavPage, type RoleCode, type RouteState } from '../lib/types';

interface Props {
  user: AuthUser;
  userLevel?: { level: number; rankTitle: string; accentColor: string } | null;
  route: RouteState;
  currentLabel: string;
  canGoBack: boolean;
  canGoForward: boolean;
  backLabel: string;
  onGoBack: () => void;
  onGoForward: () => void;
  onNavigate: (next: RouteState) => void;
  onLogout: () => void;
  unreadCount: number;
  notifications: Array<{ id: string; title: string; body: string; link_path: string | null; is_read: number; created_at: string }>;
  onMarkAllRead: () => void;
  animationsEnabled: boolean;
  soundEnabled: boolean;
  onToggleAnimations: () => void;
  onToggleSound: () => void;
  onStartTour: () => void;
  milestoneBanner: { title: string; description: string; tier: string } | null;
  onDismissMilestone: () => void;
  children: React.ReactNode;
}

function parseLinkToRoute(link: string | null): RouteState | null {
  if (!link) return null;
  try {
    const u = new URL(link, 'http://local');
    if (u.pathname.startsWith('/episodes/')) {
      const epId = u.pathname.replace('/episodes/', '').trim();
      if (epId) return { page: 'episodes', episodeId: epId, episodeTab: u.searchParams.get('tab') || undefined };
    }
    if (u.pathname.startsWith('/reviews')) {
      return {
        page: 'reviews',
        deliverableId: u.searchParams.get('deliverableId') || undefined,
        versionId: u.searchParams.get('versionId') || undefined,
      };
    }
    if (u.pathname.startsWith('/short-form')) {
      return { page: 'short-form', clipId: u.searchParams.get('clipId') || undefined };
    }
    if (u.pathname.startsWith('/publishing')) return { page: 'publishing' };
    if (u.pathname.startsWith('/tasks')) return { page: 'tasks' };
    if (u.pathname.startsWith('/media')) return { page: 'media' };
  } catch {
    return null;
  }
  return null;
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string }>; roles: RoleCode[] }>;
}> = [
  {
    title: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'producer', 'camera_crew', 'editor', 'reviewer', 'publisher'] },
      { id: 'shows', label: 'Shows', icon: Tv, roles: ['admin', 'producer'] },
      { id: 'episodes', label: 'Episodes', icon: Clapperboard, roles: ['admin', 'producer', 'camera_crew', 'publisher'] },
      { id: 'tasks', label: 'My Tasks', icon: CheckSquare, roles: ['admin', 'producer', 'camera_crew', 'editor'] },
    ],
  },
  {
    title: 'Post-Production',
    items: [
      { id: 'media', label: 'Media Library', icon: HardDrive, roles: ['admin', 'producer', 'camera_crew'] },
      { id: 'editing', label: 'Editing', icon: Film, roles: ['admin', 'producer', 'editor'] },
      { id: 'reviews', label: 'Reviews', icon: Video, roles: ['admin', 'producer', 'editor', 'reviewer'] },
      { id: 'short-form', label: 'Clip Factory', icon: Scissors, roles: ['admin', 'producer', 'editor', 'reviewer', 'publisher'] },
    ],
  },
  {
    title: 'Release',
    items: [
      { id: 'publishing', label: 'Publishing', icon: Calendar, roles: ['admin', 'producer', 'publisher'] },
      { id: 'analytics', label: 'Analytics', icon: BarChart3, roles: ['admin', 'producer', 'publisher'] },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { id: 'team', label: 'Team', icon: Users, roles: ['admin', 'producer'] },
      { id: 'settings', label: 'Settings', icon: Settings, roles: ['admin', 'producer', 'camera_crew', 'editor', 'reviewer', 'publisher'] },
    ],
  },
];

export function AppShell({
  user,
  userLevel,
  route,
  currentLabel,
  canGoBack,
  canGoForward,
  backLabel,
  onGoBack,
  onGoForward,
  onNavigate,
  onLogout,
  unreadCount,
  notifications,
  onMarkAllRead,
  animationsEnabled,
  soundEnabled,
  onToggleAnimations,
  onToggleSound,
  onStartTour,
  milestoneBanner,
  onDismissMilestone,
  children,
}: Props) {
  const [notifOpen, setNotifOpen] = useState(false);
  const isCinemaMode = route.page === 'reviews';
  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => hasRole(user, it.roles)),
  })).filter((g) => g.items.length > 0);

  return (
    <div className={`min-h-screen flex bg-[#080C15] text-slate-100 ${animationsEnabled ? '' : 'reduced-motion'}`}>
      {/* Clean Grouped Left Navigation */}
      <aside className="w-56 shrink-0 bg-[#0B111E] border-r border-white/[0.06] flex flex-col select-none">
        <div
          onClick={() => onNavigate({ page: 'dashboard' })}
          className="h-14 px-4 flex items-center gap-2.5 border-b border-white/[0.06] cursor-pointer hover:bg-white/[0.02]"
        >
          <img src="/brand/bang-on-logo-dark.png" alt="Bang On" className="h-5 w-auto object-contain" />
          <span className="h-4 w-px bg-white/15" />
          <span className="font-display text-xs font-semibold text-slate-300 tracking-wide uppercase">Studio</span>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.title}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-500">{group.title}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = route.page === item.id;
                  return (
                    <button
                      key={item.id}
                      data-tour={`nav-${item.id}`}
                      onClick={() => onNavigate({ page: item.id })}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-white/[0.06]">
          <div className="flex items-center gap-2.5 mb-2.5 px-1">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center font-display font-bold text-xs text-[#070A12] shrink-0"
              style={{ backgroundColor: user.avatar_color }}
            >
              {user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-white truncate">{user.name}</span>
                {userLevel && (
                  <span
                    className="px-1.5 py-0.2 rounded font-mono-tc text-[9px] font-bold shrink-0"
                    style={{ backgroundColor: `${userLevel.accentColor}22`, color: userLevel.accentColor }}
                    title={userLevel.rankTitle}
                  >
                    LVL {userLevel.level}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 truncate capitalize">
                {userLevel?.rankTitle || (
                  <>
                    {user.roles[0]?.replace('_', ' ')}
                    {user.roles.length > 1 ? ` +${user.roles.length - 1}` : ''}
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={onLogout}
            className="w-full py-1.5 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 bg-[#0B111E]/90 backdrop-blur border-b border-white/[0.06] px-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Global Back / Forward History Navigation */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={!canGoBack}
                onClick={onGoBack}
                title={canGoBack ? `Back to ${backLabel}` : 'No previous page'}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition ${
                  canGoBack
                    ? 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 border border-white/[0.08] cursor-pointer'
                    : 'bg-white/[0.02] text-slate-600 border border-white/[0.04] cursor-not-allowed'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{canGoBack ? `Back${backLabel ? ` · ${backLabel}` : ''}` : 'Back'}</span>
              </button>
              {canGoForward && (
                <button
                  type="button"
                  onClick={onGoForward}
                  title="Forward"
                  className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/[0.08] cursor-pointer transition"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <span className="h-4 w-px bg-white/10 hidden sm:block" />

            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="text-slate-500">Bang On Studio</span>
              <span className="text-slate-600">/</span>
              <span className="text-slate-200 font-medium truncate">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              data-tour="topbar-tour"
              onClick={onStartTour}
              className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] flex items-center gap-1.5 cursor-pointer transition"
              title="Open Interactive Walkthrough"
            >
              <HelpCircle className="w-3.5 h-3.5 text-sky-400" />
              <span>Tour</span>
            </button>

            <button
              onClick={onToggleAnimations}
              title={animationsEnabled ? 'Animations On' : 'Reduced Motion'}
              className={`p-2 rounded-lg text-xs transition cursor-pointer ${
                animationsEnabled ? 'bg-white/[0.05] text-sky-300' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={onToggleSound}
              title={soundEnabled ? 'Sound Effects On' : 'Sound Effects Off'}
              className={`p-2 rounded-lg text-xs transition cursor-pointer ${
                soundEnabled ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 cursor-pointer transition"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 px-1 min-w-[16px] h-[16px] rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="dropdown-pop absolute right-0 mt-2 w-80 max-h-[380px] overflow-y-auto rounded-xl bg-[#0F172A] border border-white/12 shadow-2xl z-50 p-3">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/[0.07]">
                    <span className="text-xs font-semibold text-white">Notifications</span>
                    <button
                      onClick={() => {
                        onMarkAllRead();
                        setNotifOpen(false);
                      }}
                      className="text-[11px] text-sky-400 hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <div className="text-xs text-slate-500 py-6 text-center">You're all caught up.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {notifications.map((n) => {
                        const target = parseLinkToRoute(n.link_path);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (target) onNavigate(target);
                              setNotifOpen(false);
                            }}
                            className={`w-full text-left p-2.5 rounded-lg text-xs transition ${
                              target ? 'cursor-pointer hover:bg-sky-500/15' : ''
                            } ${
                              n.is_read ? 'bg-white/[0.02] text-slate-400' : 'bg-sky-500/10 text-slate-100'
                            }`}
                          >
                            <div className="font-medium text-white">{n.title}</div>
                            <div className="text-slate-400 mt-0.5">{n.body}</div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {milestoneBanner && !isCinemaMode && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl bg-gradient-to-r from-amber-500/15 via-sky-500/10 to-emerald-500/15 border border-amber-400/30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-400/20 flex items-center justify-center text-amber-300">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] font-medium text-amber-300">Milestone Unlocked</div>
                <div className="font-display font-bold text-sm text-white">{milestoneBanner.title}</div>
                <div className="text-xs text-slate-300">{milestoneBanner.description}</div>
              </div>
            </div>
            <button onClick={onDismissMilestone} className="px-3 py-1.5 rounded-lg text-xs bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        <main className={`flex-1 overflow-y-auto ${isCinemaMode ? 'p-4 bg-[#070A12]' : 'p-6'}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

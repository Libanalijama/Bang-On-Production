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
  SlidersHorizontal,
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
  items: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; roles: RoleCode[] }>;
}> = [
  {
    title: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'producer', 'camera_crew', 'editor', 'reviewer', 'publisher'] },
      { id: 'shows', label: 'Shows', icon: Tv, roles: ['admin', 'producer'] },
      { id: 'episodes', label: 'Episodes', icon: Clapperboard, roles: ['admin', 'producer', 'camera_crew', 'publisher'] },
      { id: 'tasks', label: 'My tasks', icon: CheckSquare, roles: ['admin', 'producer', 'camera_crew', 'editor'] },
    ],
  },
  {
    title: 'Post-production',
    items: [
      { id: 'media', label: 'Media library', icon: HardDrive, roles: ['admin', 'producer', 'camera_crew'] },
      { id: 'editing', label: 'Editing', icon: Film, roles: ['admin', 'producer', 'editor'] },
      { id: 'reviews', label: 'Reviews', icon: Video, roles: ['admin', 'producer', 'editor', 'reviewer'] },
      { id: 'short-form', label: 'Clip factory', icon: Scissors, roles: ['admin', 'producer', 'editor', 'reviewer', 'publisher'] },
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
    <div className={`min-h-screen flex bg-[#141415] text-[#EDEDED] ${animationsEnabled ? '' : 'reduced-motion'}`}>
      {/* Quiet Graphite Left Rail (256px) */}
      <aside className="w-64 shrink-0 bg-[#0F0F10] border-r border-white/[0.08] flex flex-col select-none">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'dashboard' })}
          className="h-14 px-5 flex items-center gap-3 border-b border-white/[0.08] cursor-pointer hover:bg-white/[0.02] transition-colors text-left"
        >
          <img src="/brand/bang-on-logo-dark.png" alt="Bang On" className="h-[18px] w-auto object-contain" />
          <span className="h-3.5 w-px bg-white/[0.12]" />
          <span className="text-[13px] font-medium text-[#A1A1A6]">Studio</span>
        </button>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {visibleGroups.map((group, gi) => (
            <div key={group.title} className={gi === 0 ? '' : 'mt-6'}>
              <div className="px-3 mb-2 text-[12px] font-normal text-[#85858B]">{group.title}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = route.page === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-tour={`nav-${item.id}`}
                      onClick={() => onNavigate({ page: item.id })}
                      className={`w-full h-9 flex items-center gap-2.5 px-3 rounded-[8px] text-[14px] transition-colors cursor-pointer ${
                        active
                          ? 'nav-active font-medium text-[#EDEDED]'
                          : 'font-normal text-[#A1A1A6] hover:text-[#EDEDED] hover:bg-white/[0.04] border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-[#EDEDED]' : 'text-[#85858B]'}`}
                        strokeWidth={1.5}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Quiet Account Footer */}
        <div className="p-3 border-t border-white/[0.08] space-y-2">
          <div className="flex items-center gap-2.5 px-2 py-1">
            <div className="w-8 h-8 rounded-[8px] bg-[#232325] border border-white/[0.08] flex items-center justify-center font-mono-tc text-[11px] font-medium text-[#EDEDED] shrink-0">
              {user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[#EDEDED] truncate">{user.name}</span>
                {userLevel && (
                  <span className="font-mono-tc text-[11px] text-[#85858B] shrink-0">Lv. {userLevel.level}</span>
                )}
              </div>
              <div className="text-[12px] text-[#85858B] truncate">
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
            type="button"
            onClick={onLogout}
            className="w-full h-8 px-3 rounded-[8px] text-[#A1A1A6] hover:text-[#EDEDED] hover:bg-white/[0.05] text-[13px] flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#141415]">
        <header className="h-14 shrink-0 bg-[#141415]/95 backdrop-blur border-b border-white/[0.08] px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Global Back / Forward History Controls */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={!canGoBack}
                onClick={onGoBack}
                title={canGoBack ? `Back to ${backLabel}` : 'No previous page'}
                className={`h-8 px-2.5 rounded-[8px] text-[13px] inline-flex items-center gap-1.5 max-w-[148px] transition-colors ${
                  canGoBack
                    ? 'btn-secondary text-[#EDEDED] cursor-pointer'
                    : 'bg-transparent text-[#85858B]/50 border border-white/[0.05] cursor-not-allowed'
                }`}
              >
                <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span className="truncate">{canGoBack && backLabel ? backLabel : 'Back'}</span>
              </button>
              {canGoForward && (
                <button
                  type="button"
                  onClick={onGoForward}
                  title="Forward"
                  className="h-8 w-8 rounded-[8px] btn-secondary inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </button>
              )}
            </div>

            <span className="h-4 w-px bg-white/[0.08] hidden sm:block shrink-0" />

            {/* Signature Bang On Broadcast Tally + Quiet Breadcrumb */}
            <div className="hidden sm:flex items-center gap-2 text-[13px] min-w-0 flex-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#E5484D] shrink-0" title="Studio live" />
              <span className="text-[#85858B] hidden xl:inline shrink-0">Bang On Studio</span>
              <span className="text-[#85858B]/50 hidden xl:inline shrink-0">/</span>
              <span className="text-[#EDEDED] font-medium truncate">{currentLabel}</span>
            </div>
          </div>

          {/* Quiet Monochrome Utility Chrome */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-tour="topbar-tour"
              onClick={onStartTour}
              className="h-8 px-2.5 rounded-[8px] text-[13px] text-[#A1A1A6] hover:text-[#EDEDED] hover:bg-white/[0.05] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Open walkthrough"
            >
              <HelpCircle className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
              <span>Tour</span>
            </button>

            <button
              type="button"
              onClick={onToggleAnimations}
              title={animationsEnabled ? 'Motion on' : 'Reduced motion'}
              className={`h-8 w-8 rounded-[8px] inline-flex items-center justify-center transition-colors cursor-pointer ${
                animationsEnabled ? 'text-[#A1A1A6] hover:text-[#EDEDED] hover:bg-white/[0.05]' : 'text-[#85858B]/50 hover:text-[#A1A1A6]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              title={soundEnabled ? 'Sound effects on' : 'Sound effects off'}
              className={`h-8 w-8 rounded-[8px] inline-flex items-center justify-center transition-colors cursor-pointer ${
                soundEnabled ? 'text-[#EDEDED] bg-[#232325]' : 'text-[#85858B] hover:text-[#EDEDED] hover:bg-white/[0.05]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" strokeWidth={1.5} /> : <VolumeX className="w-4 h-4" strokeWidth={1.5} />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="h-8 px-2 rounded-[8px] hover:bg-white/[0.05] text-[#A1A1A6] hover:text-[#EDEDED] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Notifications"
              >
                <Bell className="w-4 h-4" strokeWidth={1.5} />
                {unreadCount > 0 && (
                  <span className="font-mono-tc text-[11px] text-[#E5484D] font-medium">{unreadCount}</span>
                )}
              </button>
              {notifOpen && (
                <div className="dropdown-pop absolute right-0 mt-2 w-80 max-h-[380px] overflow-y-auto rounded-[12px] bg-[#19191B] border border-white/[0.10] shadow-2xl shadow-black/60 z-50 p-3">
                  <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-white/[0.08]">
                    <span className="text-[13px] font-medium text-[#EDEDED]">Notifications</span>
                    <button
                      type="button"
                      onClick={() => {
                        onMarkAllRead();
                        setNotifOpen(false);
                      }}
                      className="text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer transition-colors"
                    >
                      Mark all read
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <div className="text-[13px] text-[#85858B] py-8 text-center">All caught up</div>
                  ) : (
                    <div className="space-y-1">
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
                            className={`w-full text-left p-2.5 rounded-[8px] text-[13px] transition-colors ${
                              target ? 'cursor-pointer hover:bg-[#232325]' : ''
                            } ${n.is_read ? 'text-[#85858B]' : 'bg-[#232325]/60 text-[#EDEDED]'}`}
                          >
                            <div className="font-medium text-[#EDEDED]">{n.title}</div>
                            <div className="text-[12px] text-[#A1A1A6] mt-0.5">{n.body}</div>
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
          <div className="mx-6 mt-4 p-4 rounded-[12px] bg-[#19191B] border border-white/[0.10] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[8px] bg-[#232325] border border-white/[0.08] flex items-center justify-center text-[#4CC38A]">
                <Trophy className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div>
                <div className="text-[12px] text-[#4CC38A]">Milestone unlocked</div>
                <div className="font-medium text-[14px] text-[#EDEDED]">{milestoneBanner.title}</div>
                <div className="text-[12px] text-[#A1A1A6]">{milestoneBanner.description}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissMilestone}
              className="h-8 px-3 btn-secondary text-[12px] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className={`flex-1 overflow-y-auto ${isCinemaMode ? 'p-4 bg-[#0F0F10]' : 'p-6 lg:p-8'}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

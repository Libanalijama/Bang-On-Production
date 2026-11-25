import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Calendar,
  CheckSquare,
  Clapperboard,
  Film,
  HardDrive,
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
  Zap,
} from 'lucide-react';
import type { AuthUser, NavPage, RouteState } from '../lib/types';

interface Props {
  user: AuthUser;
  route: RouteState;
  onNavigate: (next: RouteState) => void;
  onLogout: () => void;
  unreadCount: number;
  notifications: Array<{ id: string; title: string; body: string; link_path: string | null; is_read: number; created_at: string }>;
  onMarkAllRead: () => void;
  animationsEnabled: boolean;
  soundEnabled: boolean;
  onToggleAnimations: () => void;
  onToggleSound: () => void;
  milestoneBanner: { title: string; description: string; tier: string } | null;
  onDismissMilestone: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'shows', label: 'Shows', icon: Tv },
  { id: 'episodes', label: 'Episodes', icon: Clapperboard },
  { id: 'tasks', label: 'My Tasks', icon: CheckSquare },
  { id: 'media', label: 'Media Library', icon: HardDrive },
  { id: 'editing', label: 'Editing', icon: Film },
  { id: 'reviews', label: 'Reviews', icon: Video },
  { id: 'short-form', label: 'Short-Form Studio', icon: Scissors, badge: 'FACTORY' },
  { id: 'publishing', label: 'Publishing Calendar', icon: Calendar },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  user,
  route,
  onNavigate,
  onLogout,
  unreadCount,
  notifications,
  onMarkAllRead,
  animationsEnabled,
  soundEnabled,
  onToggleAnimations,
  onToggleSound,
  milestoneBanner,
  onDismissMilestone,
  children,
}: Props) {
  const [notifOpen, setNotifOpen] = useState(false);
  const isCinemaMode = route.page === 'reviews';

  return (
    <div className={`min-h-screen flex bg-[#070A12] text-[#F4F7FB] ${animationsEnabled ? '' : 'reduced-motion'}`}>
      {/* Compact Tactical Left Sidebar */}
      <aside className="w-56 shrink-0 bg-[#0C1220] border-r border-slate-800/80 flex flex-col select-none">
        <div
          onClick={() => onNavigate({ page: 'dashboard' })}
          className="h-14 px-4 flex items-center gap-2.5 border-b border-slate-800/80 cursor-pointer hover:bg-slate-900/50"
        >
          <img src="/brand/bang-on-white.png" alt="Bang On" className="h-7 w-auto object-contain" />
          <div className="leading-tight">
            <div className="font-display text-xs font-bold tracking-wider uppercase text-white">Studio</div>
            <div className="text-[10px] text-sky-400 tracking-widest uppercase font-semibold">Post-Prod</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route.page === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate({ page: item.id })}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-display font-bold tracking-wider bg-violet-500/20 text-violet-300 border border-violet-500/30">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/80 bg-[#0A0F1C]">
          <div className="flex items-center gap-2.5 mb-2">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center font-display font-bold text-xs text-[#070A12] shrink-0"
              style={{ backgroundColor: user.avatar_color }}
            >
              {user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{user.name}</div>
              <div className="text-[10px] text-slate-400 truncate uppercase tracking-wider">
                {user.roles.join(' · ')}
              </div>
            </div>
          </div>
          <button
            onClick={onLogout}
            className="w-full py-1.5 px-2.5 rounded-md bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Bar */}
        <header className="h-14 shrink-0 bg-[#0C1220]/95 backdrop-blur border-b border-slate-800/80 px-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-display uppercase tracking-widest text-emerald-400">
              <Activity className="w-3.5 h-3.5" /> Network Live
            </span>
            {isCinemaMode && (
              <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-display uppercase tracking-widest text-slate-300 border border-slate-700">
                Cinema Review Mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onToggleAnimations}
              title={animationsEnabled ? 'Animations: On (click for reduced motion)' : 'Animations: Reduced'}
              className={`px-2.5 py-1.5 rounded-md text-xs border flex items-center gap-1.5 cursor-pointer ${
                animationsEnabled
                  ? 'bg-slate-800/70 border-slate-700 text-sky-300'
                  : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{animationsEnabled ? 'FX On' : 'FX Off'}</span>
            </button>

            <button
              onClick={onToggleSound}
              title={soundEnabled ? 'Tactical Sound FX: On' : 'Tactical Sound FX: Off'}
              className={`px-2.5 py-1.5 rounded-md text-xs border flex items-center gap-1.5 cursor-pointer ${
                soundEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-500'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'SFX On' : 'SFX Off'}</span>
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-md bg-slate-800/70 hover:bg-slate-700 border border-slate-700 text-slate-300 cursor-pointer"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-96 max-h-[420px] overflow-y-auto hud-card shadow-2xl z-50 p-3">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                    <span className="font-display text-xs uppercase tracking-wider font-bold text-white">
                      Studio Notifications
                    </span>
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
                    <div className="text-xs text-slate-500 py-6 text-center">No notifications yet.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-lg border text-xs ${
                            n.is_read
                              ? 'bg-slate-900/50 border-slate-800/70 text-slate-400'
                              : 'bg-sky-500/10 border-sky-500/30 text-slate-100'
                          }`}
                        >
                          <div className="font-semibold text-white">{n.title}</div>
                          <div className="text-slate-400 mt-0.5">{n.body}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Animated Real Milestone Unlocked Toast */}
        {milestoneBanner && !isCinemaMode && (
          <div className="mx-5 mt-3 p-3.5 rounded-lg bg-gradient-to-r from-amber-500/20 via-sky-500/15 to-emerald-500/20 border border-amber-400/40 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-400/20 border border-amber-400/50 flex items-center justify-center text-amber-300">
                <Trophy className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[10px] font-display uppercase tracking-widest text-amber-300 flex items-center gap-1">
                  <Zap className="w-3 h-3" /> Milestone Unlocked · {milestoneBanner.tier}
                </div>
                <div className="font-display font-bold text-sm text-white">{milestoneBanner.title}</div>
                <div className="text-xs text-slate-300">{milestoneBanner.description}</div>
              </div>
            </div>
            <button
              onClick={onDismissMilestone}
              className="px-2.5 py-1 rounded text-xs bg-slate-900/80 hover:bg-slate-800 text-slate-300 border border-slate-700 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Page Canvas */}
        <main className={`flex-1 overflow-y-auto ${isCinemaMode ? 'p-3 bg-[#070A12]' : 'p-5'}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { LoginScreen } from './components/LoginScreen';
import { OnboardingTour } from './components/OnboardingTour';
import { api } from './lib/api';
import { playTone, setSoundEnabled } from './lib/sound';
import type { AuthUser, NavPage, RouteState } from './lib/types';
import { DashboardPage } from './pages/DashboardPage';
import { ShowsPage } from './pages/ShowsPage';
import { EpisodesPage } from './pages/EpisodesPage';
import { EpisodeWorkspacePage } from './pages/EpisodeWorkspacePage';
import { EditingPage, MyTasksPage } from './pages/TasksAndEditingPages';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { ReviewsPage } from './pages/ReviewsPage';
import { ShortFormStudioPage } from './pages/ShortFormStudioPage';
import { PublishingPage } from './pages/PublishingPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { SettingsPage, TeamPage } from './pages/TeamAndSettingsPages';

const PAGE_LABELS: Record<NavPage, string> = {
  dashboard: 'Dashboard',
  shows: 'Shows',
  episodes: 'Episodes',
  tasks: 'My tasks',
  media: 'Media library',
  editing: 'Editing',
  reviews: 'Reviews',
  'short-form': 'Clip factory',
  publishing: 'Publishing',
  analytics: 'Analytics',
  team: 'Team',
  settings: 'Settings',
};

function describeRoute(r: RouteState): string {
  if (r.page === 'episodes' && r.episodeId) return 'Episode workspace';
  if (r.page === 'episodes' && r.showId) return 'Show episodes';
  return PAGE_LABELS[r.page] || 'Studio';
}

function routesEqual(a: RouteState, b: RouteState): boolean {
  return (
    a.page === b.page &&
    a.showId === b.showId &&
    a.episodeId === b.episodeId &&
    a.episodeTab === b.episodeTab &&
    a.deliverableId === b.deliverableId &&
    a.versionId === b.versionId &&
    a.clipId === b.clipId
  );
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [navHistory, setNavHistory] = useState<{ stack: RouteState[]; index: number }>({
    stack: [{ page: 'dashboard' }],
    index: 0,
  });
  const route = navHistory.stack[navHistory.index] || { page: 'dashboard' };
  const canGoBack = navHistory.index > 0;
  const canGoForward = navHistory.index < navHistory.stack.length - 1;
  const backLabel = canGoBack ? describeRoute(navHistory.stack[navHistory.index - 1]) : '';
  const currentLabel = describeRoute(route);

  const navigate = useCallback((next: RouteState) => {
    setNavHistory((prev) => {
      const cur = prev.stack[prev.index];
      if (cur && routesEqual(cur, next)) return prev;
      const sliced = prev.stack.slice(0, prev.index + 1);
      const nextStack = [...sliced, next].slice(-50);
      const nextIdx = nextStack.length - 1;
      try {
        window.history.pushState({ bangonNavIdx: nextIdx, route: next }, '');
      } catch {
        // ignore sandboxed history errors
      }
      return { stack: nextStack, index: nextIdx };
    });
  }, []);

  const goBack = useCallback(() => {
    playTone('tick');
    setNavHistory((prev) => {
      if (prev.index <= 0) return prev;
      return { ...prev, index: prev.index - 1 };
    });
  }, []);

  const goForward = useCallback(() => {
    playTone('tick');
    setNavHistory((prev) => {
      if (prev.index >= prev.stack.length - 1) return prev;
      return { ...prev, index: prev.index + 1 };
    });
  }, []);

  // Sync browser Back/Forward gestures (trackpad swipe / browser back button) with studio history
  useEffect(() => {
    try {
      window.history.replaceState({ bangonNavIdx: 0, route: { page: 'dashboard' } }, '');
    } catch {
      // ignore
    }
    const onPop = (e: PopStateEvent) => {
      const state = e.state as { bangonNavIdx?: number; route?: RouteState } | null;
      if (state && typeof state.bangonNavIdx === 'number') {
        setNavHistory((prev) => {
          if (state.bangonNavIdx! >= 0 && state.bangonNavIdx! < prev.stack.length) {
            return { ...prev, index: state.bangonNavIdx! };
          }
          if (state.route) {
            const nextStack = [...prev.stack, state.route].slice(-50);
            return { stack: nextStack, index: nextStack.length - 1 };
          }
          return prev;
        });
      } else {
        setNavHistory((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; body: string; link_path: string | null; is_read: number; created_at: string }>>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [soundEnabled, setSoundEnabledState] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [milestoneBanner, setMilestoneBanner] = useState<{ title: string; description: string; tier: string } | null>(null);
  const [userLevel, setUserLevel] = useState<{ level: number; rankTitle: string; accentColor: string } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  async function refreshNotifications() {
    try {
      const res = await api<{ notifications: typeof notifications; unreadCount: number }>('/api/notifications');
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore if signed out
    }
  }

  function hydrateUserPrefs(u: AuthUser) {
    setUser(u);
    const anim = u.notification_prefs?.animationsEnabled !== false;
    const snd = Boolean(u.notification_prefs?.soundEnabled);
    setAnimationsEnabled(anim);
    setSoundEnabledState(snd);
    setSoundEnabled(snd);
    if (!u.notification_prefs?.onboardingCompleted) {
      setShowTour(true);
    }
  }

  useEffect(() => {
    api<{ user: AuthUser }>('/api/auth/me')
      .then((res) => hydrateUserPrefs(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshNotifications();
    const es = new EventSource('/api/events', { withCredentials: true });
    const bump = () => setRefreshTick((t) => t + 1);

    es.addEventListener('activity', bump);
    es.addEventListener('job_progress', bump);
    es.addEventListener('job_completed', () => {
      playTone('success');
      bump();
      refreshNotifications();
    });
    es.addEventListener('job_failed', () => {
      playTone('error');
      bump();
      refreshNotifications();
    });
    es.addEventListener('notification', () => refreshNotifications());
    es.addEventListener('milestone_unlocked', (e) => {
      try {
        const parsed = JSON.parse((e as MessageEvent).data) as { payload: { title: string; description: string; tier: string } };
        setMilestoneBanner(parsed.payload);
        playTone('milestone');
        bump();
      } catch {
        // ignore
      }
    });

    return () => es.close();
  }, [user]);

  async function handleToggleAnimations() {
    const next = !animationsEnabled;
    setAnimationsEnabled(next);
    await api('/api/auth/preferences', { method: 'PATCH', body: { animationsEnabled: next } }).catch(() => {});
  }

  async function handleToggleSound() {
    const next = !soundEnabled;
    setSoundEnabledState(next);
    setSoundEnabled(next);
    if (next) playTone('tick');
    await api('/api/auth/preferences', { method: 'PATCH', body: { soundEnabled: next } }).catch(() => {});
  }

  async function handleCompleteTour() {
    setShowTour(false);
    await api('/api/auth/preferences', { method: 'PATCH', body: { onboardingCompleted: true } }).catch(() => {});
  }

  async function handleLogout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setUserLevel(null);
    setShowTour(false);
    setNavHistory({ stack: [{ page: 'dashboard' }], index: 0 });
  }

  if (checkingAuth) {
    return <div className="min-h-screen bg-[#141415] flex items-center justify-center text-[13px] text-[#85858B]">Loading Bang On Studio...</div>;
  }

  if (!user) {
    return <LoginScreen onLoggedIn={hydrateUserPrefs} />;
  }

  return (
    <>
      <AppShell
        user={user}
        userLevel={userLevel}
        route={route}
        currentLabel={currentLabel}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        backLabel={backLabel}
        onGoBack={goBack}
        onGoForward={goForward}
        onNavigate={(next) => {
          playTone('tick');
          navigate(next);
        }}
        onLogout={handleLogout}
        unreadCount={unreadCount}
        notifications={notifications}
        onMarkAllRead={async () => {
          await api('/api/notifications/read-all', { method: 'POST' });
          refreshNotifications();
        }}
        animationsEnabled={animationsEnabled}
        soundEnabled={soundEnabled}
        onToggleAnimations={handleToggleAnimations}
        onToggleSound={handleToggleSound}
        onStartTour={() => setShowTour(true)}
        milestoneBanner={milestoneBanner}
        onDismissMilestone={() => setMilestoneBanner(null)}
      >
        {route.page === 'dashboard' && (
          <DashboardPage
            user={user}
            onNavigate={navigate}
            onLevelLoaded={setUserLevel}
            refreshTick={refreshTick}
          />
        )}
        {route.page === 'shows' && <ShowsPage user={user} onNavigate={navigate} />}
        {route.page === 'episodes' && !route.episodeId && (
          <EpisodesPage user={user} initialShowId={route.showId} onNavigate={navigate} />
        )}
        {route.page === 'episodes' && route.episodeId && (
          <EpisodeWorkspacePage user={user} episodeId={route.episodeId} initialTab={route.episodeTab} onNavigate={navigate} />
        )}
        {route.page === 'tasks' && <MyTasksPage user={user} onNavigate={navigate} />}
        {route.page === 'media' && <MediaLibraryPage user={user} onNavigate={navigate} />}
        {route.page === 'editing' && <EditingPage user={user} onNavigate={navigate} />}
        {route.page === 'reviews' && (
          <ReviewsPage
            user={user}
            initialDeliverableId={route.deliverableId}
            initialVersionId={route.versionId}
            onNavigate={navigate}
          />
        )}
        {route.page === 'short-form' && (
          <ShortFormStudioPage user={user} initialClipId={route.clipId} refreshTick={refreshTick} />
        )}
        {route.page === 'publishing' && <PublishingPage user={user} />}
        {route.page === 'analytics' && <AnalyticsPage user={user} />}
        {route.page === 'team' && <TeamPage user={user} />}
        {route.page === 'settings' && (
          <SettingsPage
            user={user}
            animationsEnabled={animationsEnabled}
            soundEnabled={soundEnabled}
            onToggleAnimations={handleToggleAnimations}
            onToggleSound={handleToggleSound}
          />
        )}
      </AppShell>

      {showTour && <OnboardingTour route={route} onComplete={handleCompleteTour} onNavigate={navigate} />}
    </>
  );
}

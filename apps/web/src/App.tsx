import React, { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { LoginScreen } from './components/LoginScreen';
import { OnboardingTour } from './components/OnboardingTour';
import { api } from './lib/api';
import { playTone, setSoundEnabled } from './lib/sound';
import type { AuthUser, RouteState } from './lib/types';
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

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [route, setRoute] = useState<RouteState>({ page: 'dashboard' });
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
    setShowTour(false);
    setRoute({ page: 'dashboard' });
  }

  if (checkingAuth) {
    return <div className="min-h-screen bg-[#080C15] flex items-center justify-center text-xs text-slate-400">Loading Bang On Studio...</div>;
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
        onNavigate={(next) => {
          playTone('tick');
          setRoute(next);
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
            onNavigate={setRoute}
            onLevelLoaded={setUserLevel}
            refreshTick={refreshTick}
          />
        )}
        {route.page === 'shows' && <ShowsPage user={user} onNavigate={setRoute} />}
        {route.page === 'episodes' && !route.episodeId && (
          <EpisodesPage user={user} initialShowId={route.showId} onNavigate={setRoute} />
        )}
        {route.page === 'episodes' && route.episodeId && (
          <EpisodeWorkspacePage user={user} episodeId={route.episodeId} initialTab={route.episodeTab} onNavigate={setRoute} />
        )}
        {route.page === 'tasks' && <MyTasksPage user={user} onNavigate={setRoute} />}
        {route.page === 'media' && <MediaLibraryPage user={user} onNavigate={setRoute} />}
        {route.page === 'editing' && <EditingPage onNavigate={setRoute} />}
        {route.page === 'reviews' && (
          <ReviewsPage
            user={user}
            initialDeliverableId={route.deliverableId}
            initialVersionId={route.versionId}
            onNavigate={setRoute}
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

      {showTour && <OnboardingTour route={route} onComplete={handleCompleteTour} onNavigate={setRoute} />}
    </>
  );
}

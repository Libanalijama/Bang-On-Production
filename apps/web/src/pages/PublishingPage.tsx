import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ChevronDown, ChevronRight, ClipboardCopy, ExternalLink, Link2, Plus, RotateCw, Settings2, Trash2, UploadCloud, X } from 'lucide-react';
import { Select } from '../components/Select';
import { api, prettyStatus, statusColor } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser } from '../lib/types';

export function PublishingPage({ user }: { user: AuthUser }) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [ready, setReady] = useState<Array<Record<string, unknown>>>([]);
  const [accounts, setAccounts] = useState<Array<Record<string, unknown>>>([]);
  const [socialStatus, setSocialStatus] = useState<Record<string, Record<string, unknown>>>({});

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [devSetupOpen, setDevSetupOpen] = useState(false);

  const [form, setForm] = useState({
    deliverable_id: '',
    video_version_id: '',
    publishing_account_id: '',
    platform: 'youtube',
    publish_mode: 'manual',
    scheduled_for: new Date(Date.now() + 86400_000).toISOString().slice(0, 16),
    title: '',
    description: '',
  });

  const [oauthForm, setOauthForm] = useState({
    ytClientId: '',
    ytClientSecret: '',
    igUserId: '',
    igAccessToken: '',
    ttClientKey: '',
    ttClientSecret: '',
  });

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canPublish = hasRole(user, ['admin', 'producer', 'publisher']);
  const isProducer = hasRole(user, ['admin', 'producer']);

  async function load() {
    const [cal, acc, soc] = await Promise.all([
      api<{ items: Array<Record<string, unknown>>; readyToSchedule: Array<Record<string, unknown>> }>('/api/publishing/calendar'),
      api<{ accounts: Array<Record<string, unknown>> }>('/api/publishing/accounts'),
      api<{ configuredApps: Record<string, Record<string, unknown>> }>('/api/integrations/social'),
    ]);
    setItems(cal.items);
    setReady(cal.readyToSchedule);
    setAccounts(acc.accounts);
    setSocialStatus(soc.configuredApps || {});
    if (!form.publishing_account_id && acc.accounts[0]) {
      setForm((f) => ({
        ...f,
        publishing_account_id: acc.accounts[0].id as string,
        platform: acc.accounts[0].platform as string,
      }));
    }
    if (!form.deliverable_id && cal.readyToSchedule[0]) {
      setForm((f) => ({
        ...f,
        deliverable_id: cal.readyToSchedule[0].deliverable_id as string,
        video_version_id: cal.readyToSchedule[0].approved_version_id as string,
        title: cal.readyToSchedule[0].title as string,
      }));
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function schedulePost(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await api('/api/publishing/schedule', {
        method: 'POST',
        body: { ...form, scheduled_for: new Date(form.scheduled_for).toISOString() },
      });
      playTone('success');
      setScheduleOpen(false);
      setMsg('Scheduled on Publishing Calendar.');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not schedule');
    }
  }

  async function undoPublication(id: string, title: string) {
    if (!window.confirm(`Undo & remove "${title}"? The video will stay Approved so you can re-schedule anytime.`)) return;
    setErr('');
    await api(`/api/publishing/${id}`, { method: 'DELETE' });
    playTone('tick');
    setMsg(`Removed "${title}" and restored status to Approved.`);
    load();
  }

  async function confirmManualPublish(id: string) {
    const url = window.prompt('Paste the live video URL (e.g. https://youtube.com/watch?v=...):');
    if (!url) return;
    setErr('');
    try {
      await api(`/api/publishing/${id}/confirm-manual`, { method: 'POST', body: { published_url: url.trim() } });
      playTone('milestone');
      setMsg('Marked as published.');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Invalid URL or error');
    }
  }

  async function uploadDirectToYouTube(id: string) {
    setErr('');
    try {
      const res = await api<{ publishedUrl: string }>(`/api/publishing/${id}/upload-youtube`, { method: 'POST' });
      playTone('milestone');
      setMsg(`Uploaded & scheduled on YouTube: ${res.publishedUrl}`);
      load();
    } catch (ex) {
      playTone('error');
      setErr(ex instanceof Error ? ex.message : 'YouTube upload failed');
      load();
    }
  }

  async function saveSocialKeys(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    await api('/api/integrations/social', {
      method: 'PUT',
      body: {
        youtube: oauthForm.ytClientId || oauthForm.ytClientSecret ? { clientId: oauthForm.ytClientId, clientSecret: oauthForm.ytClientSecret } : undefined,
        instagram: oauthForm.igUserId || oauthForm.igAccessToken ? { igUserId: oauthForm.igUserId, accessToken: oauthForm.igAccessToken } : undefined,
        tiktok: oauthForm.ttClientKey || oauthForm.ttClientSecret ? { clientKey: oauthForm.ttClientKey, clientSecret: oauthForm.ttClientSecret } : undefined,
      },
    });
    playTone('success');
    setMsg('Saved channel API credentials.');
    load();
  }

  async function startYouTubeOAuth() {
    setErr('');
    try {
      const res = await api<{ authUrl: string }>('/api/oauth/youtube/start?accountId=pub-yt-main');
      window.open(res.authUrl, '_blank');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Add Google Client ID & Secret first');
    }
  }

  return (
    <div className="space-y-5 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Publishing</h1>
          <p className="text-xs text-slate-400 mt-0.5">Schedule and publish approved episodes and clips</p>
        </div>
        <div className="flex items-center gap-2">
          {isProducer && (
            <button
              onClick={() => setConnectOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-sky-400" /> Connect Channels
            </button>
          )}
          {canPublish && (
            <button
              onClick={() => setScheduleOpen(true)}
              className="px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Schedule Release
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-emerald-300/80 hover:text-white cursor-pointer p-0.5" title="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="text-rose-300/80 hover:text-white cursor-pointer p-0.5" title="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Scheduled & Published Releases with Undo/Delete */}
      <div className="space-y-3">
        {items.map((it) => {
          const isYt = it.platform === 'youtube' || it.platform === 'youtube_shorts';
          const isConnected = it.auth_mode === 'oauth_connected';
          return (
            <div
              key={it.id as string}
              className="hud-card p-4 flex flex-wrap items-center justify-between gap-4"
              style={{ borderLeftColor: it.brand_color as string, borderLeftWidth: '3px' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono-tc text-xs font-semibold text-slate-300">{it.episode_code as string}</span>
                  <span className="px-2 py-0.5 rounded-md bg-white/[0.06] text-[11px] text-slate-300">{prettyStatus(it.platform as string)}</span>
                  <span className="text-sm font-semibold text-white">{it.title as string}</span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] ${statusColor(it.status as string)}`}>
                    {prettyStatus(it.status as string)}
                  </span>
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {it.account_name as string} · V{it.version_number as number} · {new Date(it.scheduled_for as string).toLocaleString()}
                </div>
                {Boolean(it.last_error) && <div className="text-xs text-rose-300 mt-1">{String(it.last_error)}</div>}
                {Boolean(it.published_url) && (
                  <a href={it.published_url as string} target="_blank" rel="noreferrer" className="text-xs text-sky-400 hover:underline inline-flex items-center gap-1 mt-1">
                    {it.published_url as string} <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {canPublish && (
                <div className="flex items-center gap-2">
                  {it.status === 'failed' && (
                    <button
                      onClick={async () => {
                        await api(`/api/publishing/${it.id}/retry`, { method: 'POST' });
                        load();
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Retry
                    </button>
                  )}
                  {it.status !== 'published' && isYt && isConnected && (
                    <button
                      onClick={() => uploadDirectToYouTube(it.id as string)}
                      className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <UploadCloud className="w-3.5 h-3.5" /> Upload to YouTube
                    </button>
                  )}
                  {it.status !== 'published' && (
                    <button
                      onClick={() => confirmManualPublish(it.id as string)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Live URL
                    </button>
                  )}
                  <button
                    onClick={() => undoPublication(it.id as string, it.title as string)}
                    className="p-2 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                    title="Undo / Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {items.length === 0 && (
          <div className="hud-card p-12 text-center text-xs text-slate-400">
            <Calendar className="w-8 h-8 mx-auto mb-2 text-slate-600" />
            Nothing scheduled yet. Approve a video or clip, then click <strong>Schedule Release</strong>.
          </div>
        )}
      </div>

      {/* Schedule Release Modal */}
      {scheduleOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={schedulePost} className="w-full max-w-lg rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Schedule Approved Cut</h2>
              <button type="button" onClick={() => setScheduleOpen(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            {ready.length === 0 ? (
              <div className="py-4 text-amber-300">Approve a video in Reviews or a clip in Clip Factory before scheduling.</div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-slate-400 mb-1">Approved Video</label>
                  <Select
                    value={form.deliverable_id}
                    onChange={(val) => {
                      const chosen = ready.find((r) => r.deliverable_id === val);
                      if (chosen) {
                        setForm({
                          ...form,
                          deliverable_id: chosen.deliverable_id as string,
                          video_version_id: chosen.approved_version_id as string,
                          title: chosen.title as string,
                        });
                      }
                    }}
                    className="w-full"
                    options={ready.map((r) => ({
                      value: r.deliverable_id as string,
                      label: `${r.episode_code} · ${r.title} (V${r.version_number})`,
                      dotColor: r.brand_color as string,
                    }))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Channel</label>
                    <Select
                      value={form.publishing_account_id}
                      onChange={(val) => {
                        const acc = accounts.find((a) => a.id === val);
                        setForm({
                          ...form,
                          publishing_account_id: val,
                          platform: (acc?.platform as string) || 'youtube',
                          publish_mode: acc?.auth_mode === 'oauth_connected' ? 'direct_api' : 'manual',
                        });
                      }}
                      className="w-full"
                      options={accounts.map((a) => ({
                        value: a.id as string,
                        label: `${a.account_name}${a.auth_mode === 'oauth_connected' ? ' (Connected)' : ''}`,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Date & Time</label>
                    <input
                      type="datetime-local"
                      value={form.scheduled_for}
                      onChange={(e) => setForm({ ...form, scheduled_for: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Post Title</label>
                  <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Description / Caption</label>
                  <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-[#0B111E] border border-white/10" />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setScheduleOpen(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-400 text-[#070A12] font-semibold cursor-pointer">Schedule</button>
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Simplified Connect Social Channels Modal (Clean 1-Click Cards + Collapsible Admin Developer Setup) */}
      {connectOpen && (() => {
        const ytConnected = accounts.some((a) => (a.platform === 'youtube' || a.platform === 'youtube_shorts') && a.auth_mode === 'oauth_connected');
        const igConnected = Boolean(socialStatus.instagram?.hasAccessToken) || accounts.some((a) => a.platform === 'instagram_reels' && a.auth_mode === 'oauth_connected');
        const ttReady = Boolean(socialStatus.tiktok?.hasClientKey);
        const ytKeysSaved = Boolean(socialStatus.youtube?.hasClientId);
        const ytRedirectUri = String(socialStatus.youtube?.redirectUri || 'http://127.0.0.1:4000/api/oauth/youtube/callback');

        return (
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-2xl bg-[#0F172A] border border-white/12 p-6 space-y-4 dropdown-pop text-xs max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Connect Social Channels</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Admins save developer app keys once — after that, anyone connects with one click. Manual publishing always works without API keys.
                  </p>
                </div>
                <button type="button" onClick={() => setConnectOpen(false)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Clean 1-Click Channel Cards */}
              <div className="space-y-2.5">
                {/* YouTube */}
                <div className="p-4 rounded-xl bg-[#0B111E] border border-white/[0.07] flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white text-sm">YouTube & Analytics</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          ytConnected
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : ytKeysSaved
                              ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                              : 'bg-white/[0.05] border-white/10 text-slate-400'
                        }`}
                      >
                        {ytConnected ? 'Connected' : ytKeysSaved ? 'Ready to Sign In' : 'Manual Mode'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {ytConnected
                        ? 'Direct upload, scheduling, and live YouTube analytics enabled.'
                        : ytKeysSaved
                          ? 'Google app is ready. Sign in to connect your Bang On channel.'
                          : 'Add Google OAuth keys once in Admin Setup to enable 1-click sign-in.'}
                    </p>
                  </div>
                  {ytKeysSaved ? (
                    <button
                      type="button"
                      onClick={startYouTubeOAuth}
                      className="px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs shrink-0 cursor-pointer"
                    >
                      {ytConnected ? 'Reconnect' : 'Sign in with Google'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDevSetupOpen(true)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 font-medium shrink-0 cursor-pointer"
                    >
                      Set up
                    </button>
                  )}
                </div>

                {/* Instagram Reels */}
                <div className="p-4 rounded-xl bg-[#0B111E] border border-white/[0.07] flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white text-sm">Instagram Reels</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          igConnected
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-white/[0.05] border-white/10 text-slate-400'
                        }`}
                      >
                        {igConnected ? 'Connected' : 'Manual Mode'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {igConnected ? 'Meta Business Graph token saved.' : 'Optional: add Meta Business Account ID & token in Admin Setup.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDevSetupOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 font-medium shrink-0 cursor-pointer"
                  >
                    {igConnected ? 'Manage' : 'Set up'}
                  </button>
                </div>

                {/* TikTok */}
                <div className="p-4 rounded-xl bg-[#0B111E] border border-white/[0.07] flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white text-sm">TikTok</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          ttReady
                            ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                            : 'bg-white/[0.05] border-white/10 text-slate-400'
                        }`}
                      >
                        {ttReady ? 'App Keys Saved' : 'Manual Mode'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {ttReady ? 'TikTok Content Posting keys configured.' : 'Schedule & export clips now, or add TikTok Developer keys later.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDevSetupOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 font-medium shrink-0 cursor-pointer"
                  >
                    {ttReady ? 'Manage' : 'Set up'}
                  </button>
                </div>
              </div>

              {/* Collapsible Admin Developer App Setup Drawer */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0B111E]/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setDevSetupOpen((o) => !o)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.03] cursor-pointer transition"
                >
                  <span className="flex items-center gap-2">
                    <Settings2 className="w-3.5 h-3.5 text-sky-400" />
                    Admin Developer Setup (One-Time App Keys)
                  </span>
                  {devSetupOpen ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                </button>

                {devSetupOpen && (
                  <form onSubmit={saveSocialKeys} className="p-4 pt-2 border-t border-white/[0.06] space-y-4">
                    {/* YouTube Keys */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">Google / YouTube OAuth App</span>
                        <span className="text-[10px] text-slate-400">Google Cloud Console</span>
                      </div>
                      <input
                        placeholder="Google OAuth Client ID"
                        value={oauthForm.ytClientId}
                        onChange={(e) => setOauthForm({ ...oauthForm, ytClientId: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-sky-400/60"
                      />
                      <input
                        type="password"
                        placeholder="Google OAuth Client Secret"
                        value={oauthForm.ytClientSecret}
                        onChange={(e) => setOauthForm({ ...oauthForm, ytClientSecret: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-sky-400/60"
                      />
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#080C15] border border-white/[0.06] text-[10px] font-mono-tc text-slate-400">
                        <span className="truncate">Redirect URI: {ytRedirectUri}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(ytRedirectUri);
                            setMsg('Copied Redirect URI');
                          }}
                          className="text-sky-400 hover:text-sky-300 shrink-0 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ClipboardCopy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                    </div>

                    {/* Instagram Keys */}
                    <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">Instagram Reels (Meta Graph API)</span>
                        <span className="text-[10px] text-slate-400">Business Account</span>
                      </div>
                      <input
                        placeholder="Instagram Business Account ID"
                        value={oauthForm.igUserId}
                        onChange={(e) => setOauthForm({ ...oauthForm, igUserId: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-sky-400/60"
                      />
                      <input
                        type="password"
                        placeholder="Long-lived Meta Graph Access Token"
                        value={oauthForm.igAccessToken}
                        onChange={(e) => setOauthForm({ ...oauthForm, igAccessToken: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-sky-400/60"
                      />
                    </div>

                    {/* TikTok Keys */}
                    <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">TikTok Content Posting API</span>
                        <span className="text-[10px] text-slate-400">TikTok for Developers</span>
                      </div>
                      <input
                        placeholder="TikTok Client Key"
                        value={oauthForm.ttClientKey}
                        onChange={(e) => setOauthForm({ ...oauthForm, ttClientKey: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-sky-400/60"
                      />
                      <input
                        type="password"
                        placeholder="TikTok Client Secret"
                        value={oauthForm.ttClientSecret}
                        onChange={(e) => setOauthForm({ ...oauthForm, ttClientSecret: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#080C15] border border-white/10 focus:outline-none focus:border-sky-400/60"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button type="submit" className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold cursor-pointer">
                        Save App Keys
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={() => setConnectOpen(false)} className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 cursor-pointer">
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

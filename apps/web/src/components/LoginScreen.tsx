import React, { useState } from 'react';
import { Lock, ShieldCheck, Tv } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser } from '../lib/types';

interface Props {
  onLoggedIn: (user: AuthUser) => void;
}

const QUICK_ACCOUNTS = [
  { label: 'Liban (Admin / Producer)', email: 'liban@bangon.tv' },
  { label: 'Maya (Editor)', email: 'maya@bangon.tv' },
  { label: 'Sam (Camera Crew)', email: 'camera@bangon.tv' },
  { label: 'Priya (Content / Publisher)', email: 'priya@bangon.tv' },
  { label: 'Jordan (Reviewer)', email: 'jordan@bangon.tv' },
];

export function LoginScreen({ onLoggedIn }: Props) {
  const [email, setEmail] = useState('liban@bangon.tv');
  const [password, setPassword] = useState('BangOn2026!');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      onLoggedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#070A12] flex items-center justify-center p-6 relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.22), transparent 40%), radial-gradient(circle at 80% 80%, rgba(16,185,129,0.18), transparent 40%)',
        }}
      />
      <div className="hud-card w-full max-w-md p-8 relative z-10 border-t-2 border-t-sky-400">
        <div className="flex flex-col items-center text-center mb-7">
          <img
            src="/brand/bang-on-white.png"
            alt="Bang On Entertainment"
            className="h-14 w-auto object-contain mb-3"
          />
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-[11px] font-display uppercase tracking-widest text-sky-300">
            <Tv className="w-3 h-3" /> Post-Production Command
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5 font-semibold">
              Studio Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#070A12] border border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5 font-semibold">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#070A12] border border-slate-700/80 text-sm focus:outline-none focus:border-sky-400"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-display font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <Lock className="w-3.5 h-3.5" />
            {loading ? 'Authenticating...' : 'Enter Command Deck'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-800">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400 mb-2">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Local Dev Role Switcher
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword('BangOn2026!');
                }}
                className="px-2 py-1 rounded text-[11px] bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

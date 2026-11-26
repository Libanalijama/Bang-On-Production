import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser } from '../lib/types';

interface Props {
  onLoggedIn: (user: AuthUser) => void;
}

const QUICK_ACCOUNTS = [
  { label: 'Liban · Full studio', email: 'liban@bangon.tv' },
  { label: 'Maya · Editor', email: 'maya@bangon.tv' },
  { label: 'Sam · Camera crew', email: 'camera@bangon.tv' },
  { label: 'Priya · Publishing', email: 'priya@bangon.tv' },
  { label: 'Jordan · Reviewer', email: 'jordan@bangon.tv' },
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
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0F0F10] flex items-center justify-center p-6">
      <div className="w-full max-w-[400px] rounded-[16px] bg-[#19191B] border border-white/[0.08] p-8 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <img
              src="/brand/bang-on-logo-dark.png"
              alt="Bang On Entertainment"
              className="h-6 w-auto object-contain"
            />
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#85858B] font-mono-tc">
              <span className="w-1.5 h-1.5 rounded-full bg-[#E5484D]" />
              Studio
            </span>
          </div>
          <div>
            <h1 className="text-[22px] font-medium text-[#EDEDED] tracking-tight">Sign in to Bang On Studio</h1>
            <p className="text-[13px] text-[#A1A1A6] mt-1">Post-production, edit review, and release control</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[13px] text-[#A1A1A6] mb-1.5">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full h-10 px-3 rounded-[8px] bg-[#141415] border border-white/[0.10] text-[14px] text-[#EDEDED] focus:outline-none focus:border-white/30 transition-colors"
            />
          </div>
          <div>
            <label className="block text-[13px] text-[#A1A1A6] mb-1.5">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full h-10 px-3 rounded-[8px] bg-[#141415] border border-white/[0.10] text-[14px] text-[#EDEDED] focus:outline-none focus:border-white/30 transition-colors"
            />
          </div>

          {error && (
            <div className="p-3 rounded-[8px] bg-[#E5484D]/10 border border-[#E5484D]/25 text-[13px] text-[#E5484D]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 btn-primary text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Lock className="w-4 h-4" strokeWidth={1.5} />
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="pt-5 border-t border-white/[0.08] space-y-2.5">
          <div className="text-[12px] text-[#85858B]">Switch local crew account</div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_ACCOUNTS.map((acc) => {
              const selected = email === acc.email;
              return (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword('BangOn2026!');
                  }}
                  className={`px-2.5 py-1 rounded-[6px] text-[12px] border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#232325] border-white/[0.18] text-[#EDEDED]'
                      : 'bg-[#141415] border-white/[0.07] text-[#A1A1A6] hover:text-[#EDEDED] hover:border-white/[0.12]'
                  }`}
                >
                  {acc.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

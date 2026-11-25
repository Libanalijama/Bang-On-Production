import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Calendar,
  Clapperboard,
  HardDrive,
  Scissors,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { NavPage, RouteState } from '../lib/types';

interface Props {
  onComplete: () => void;
  onNavigate: (next: RouteState) => void;
}

const STEPS: Array<{
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  targetPage?: NavPage;
}> = [
  {
    title: 'Welcome to Bang On Studio',
    subtitle: 'Your entire post-production pipeline in one place',
    description:
      'Everything starts the moment filming wraps and ends after your episodes and clips are live. No more chasing editors on WhatsApp or hunting for files.',
    highlights: [
      'Every episode has one clear owner, status, deadline, and workspace.',
      'Progress bars and milestones update automatically from real approvals.',
      'You can replay this guide anytime from the Tour button in the top bar.',
    ],
    icon: Sparkles,
    accent: '#38BDF8',
    targetPage: 'dashboard',
  },
  {
    title: 'Shows & Episodes',
    subtitle: 'Organised by Show, Edition, Season and Episode',
    description:
      'Correct Me If I’m Wrong nests Sports, Internet, and Music cleanly under one brand alongside The Game In Question, The Auction, and Louder in Court.',
    highlights: [
      'Click any episode to open its permanent workspace.',
      'Follow the 8-step bar across the top from Handover to Published.',
      'Set default clip & thumbnail counts per show under Shows.',
    ],
    icon: Clapperboard,
    accent: '#10B981',
    targetPage: 'episodes',
  },
  {
    title: 'Footage Handover & NAS',
    subtitle: 'Camera crew uploads or links raw footage safely',
    description:
      'Create the episode’s NAS folders in one click, upload or index footage, and run SHA-256 verification so nothing goes missing.',
    highlights: [
      'Original footage stays safely on your NAS and is never auto-deleted.',
      'Lightweight proxies make playback fast for editors and reviewers.',
      'Handover only marks complete once real files are verified.',
    ],
    icon: HardDrive,
    accent: '#6366F1',
    targetPage: 'media',
  },
  {
    title: 'Cinema Video Reviews',
    subtitle: 'Frame-accurate feedback, drawings & version stacks',
    description:
      'Watch cuts smoothly, pause to leave timestamp notes, draw directly on frames, and compare V1 vs V2 side by side.',
    highlights: [
      'Comments stay locked to the exact version they were written on.',
      'Use In/Out points to comment on a range or turn a moment into a Clip.',
      'Press Space to play/pause, ←/→ to step frames, and C to comment.',
    ],
    icon: Video,
    accent: '#F59E0B',
    targetPage: 'reviews',
  },
  {
    title: 'Short-Form Clip Factory',
    subtitle: 'Automatic 9:16 vertical clips with captions & branding',
    description:
      'Turn long episodes into vertical clips tailored for 2-presenter shows (Split Screen) or 7-person panel shows (Panel Safe), then fine-tune in the Clip Editor.',
    highlights: [
      'Watch live progress across audio, highlights, reframing, and render.',
      'Adjust trim points, captions, framing, and Bang On logo before approving.',
      'Clips always require approval before they can be published.',
    ],
    icon: Scissors,
    accent: '#8B5CF6',
    targetPage: 'short-form',
  },
  {
    title: 'AI Packaging, Publishing & Analytics',
    subtitle: 'SEO titles, scheduled uploads & live performance',
    description:
      'Use AI to draft titles, descriptions, and hashtags (while uploading your own thumbnails), schedule approved cuts to YouTube/IG/TikTok, and track real stats.',
    highlights: [
      'Only approved video versions can be scheduled or published.',
      'Connect YouTube, Instagram, or TikTok APIs—or confirm manual live links.',
      'Undo or delete mistakes cleanly whenever needed.',
    ],
    icon: Calendar,
    accent: '#EC4899',
    targetPage: 'publishing',
  },
];

export function OnboardingTour({ onComplete, onNavigate }: Props) {
  const [idx, setIdx] = useState(0);
  const step = STEPS[idx];
  const Icon = step.icon;
  const isLast = idx === STEPS.length - 1;

  function goStep(nextIdx: number) {
    setIdx(nextIdx);
    const target = STEPS[nextIdx]?.targetPage;
    if (target) onNavigate({ page: target });
  }

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        className="w-full max-w-lg rounded-2xl bg-[#0F172A] border border-white/12 shadow-2xl overflow-hidden dropdown-pop"
        style={{ borderTopColor: step.accent, borderTopWidth: '3px' }}
      >
        {/* Top bar */}
        <div className="px-6 pt-5 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ backgroundColor: `${step.accent}22`, color: step.accent }}
            >
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-400">
                Step {idx + 1} of {STEPS.length}
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight">{step.title}</h2>
            </div>
          </div>
          <button
            onClick={onComplete}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            title="Skip guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-3 space-y-4">
          <div className="text-sm font-medium text-sky-300">{step.subtitle}</div>
          <p className="text-sm text-slate-300 leading-relaxed">{step.description}</p>

          <ul className="space-y-2 pt-1">
            {step.highlights.map((h) => (
              <li key={h} className="flex items-start gap-2.5 text-xs text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: step.accent }} />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 mt-2 bg-[#0B111E] border-t border-white/[0.06] flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {STEPS.map((_, i) => (
              <button
                key={i}
                onClick={() => goStep(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  i === idx ? 'w-6 bg-sky-400' : 'w-1.5 bg-slate-700 hover:bg-slate-500'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {idx === 0 ? (
              <button onClick={onComplete} className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer">
                Skip
              </button>
            ) : (
              <button
                onClick={() => goStep(idx - 1)}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            )}

            {isLast ? (
              <button
                onClick={() => {
                  onNavigate({ page: 'dashboard' });
                  onComplete();
                }}
                className="px-4 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5" /> Start Using Studio
              </button>
            ) : (
              <button
                onClick={() => goStep(idx + 1)}
                className="px-4 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-semibold text-xs flex items-center gap-1 cursor-pointer"
              >
                Next <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

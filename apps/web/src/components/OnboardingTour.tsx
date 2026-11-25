import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, MousePointerClick, Sparkles, X } from 'lucide-react';
import type { NavPage, RouteState } from '../lib/types';

interface Props {
  route: RouteState;
  onComplete: () => void;
  onNavigate: (next: RouteState) => void;
}

interface TourStep {
  id: string;
  selector: string;
  title: string;
  instruction: string;
  detail: string;
  expectPage?: NavPage;
  isFinal?: boolean;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'shows',
    selector: '[data-tour="nav-shows"]',
    title: 'Step 1 — Open Shows',
    instruction: 'Click "Shows" in the sidebar',
    detail: 'Customize each show with its own logo, brand color, and episodes — no rigid templates.',
    expectPage: 'shows',
  },
  {
    id: 'episodes',
    selector: '[data-tour="nav-episodes"]',
    title: 'Step 2 — Open Episodes',
    instruction: 'Click "Episodes" in the sidebar',
    detail: 'Every episode has one unified 6-stage workspace from Footage Handover to Publishing.',
    expectPage: 'episodes',
  },
  {
    id: 'reviews',
    selector: '[data-tour="nav-reviews"]',
    title: 'Step 3 — Open Reviews',
    instruction: 'Click "Reviews" in the sidebar',
    detail: 'Watch cuts smoothly, pause to leave timestamp notes or drawings on frames, and approve versions.',
    expectPage: 'reviews',
  },
  {
    id: 'clips',
    selector: '[data-tour="nav-short-form"]',
    title: 'Step 4 — Open Clip Factory',
    instruction: 'Click "Clip Factory" in the sidebar',
    detail: 'AI transcribes real speech, picks only worthy viral clips with Cold-Open hooks, tracks faces in 9:16, and lets you edit on a full timeline.',
    expectPage: 'short-form',
  },
  {
    id: 'publishing',
    selector: '[data-tour="nav-publishing"]',
    title: 'Step 5 — Open Publishing',
    instruction: 'Click "Publishing" in the sidebar',
    detail: 'Connect YouTube, Instagram, or TikTok (or confirm manual links) and schedule approved cuts.',
    expectPage: 'publishing',
  },
  {
    id: 'analytics',
    selector: '[data-tour="nav-analytics"]',
    title: 'Step 6 — Open Analytics',
    instruction: 'Click "Analytics" in the sidebar',
    detail: 'Track real views, CTR, outlier hits, and publishing streaks across every show.',
    expectPage: 'analytics',
  },
  {
    id: 'done',
    selector: '[data-tour="topbar-tour"]',
    title: 'You’re All Set!',
    instruction: 'Replay anytime from the Tour button',
    detail: 'You can click Tour in the top bar whenever a new team member or editor joins Bang On Studio.',
    isFinal: true,
  },
];

export function OnboardingTour({ route, onComplete, onNavigate }: Props) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const step = TOUR_STEPS[stepIdx];

  // Start cleanly on Dashboard when the tour opens so step 1 (Shows) is a real click!
  useEffect(() => {
    if (route.page !== 'dashboard') {
      onNavigate({ page: 'dashboard' });
    }
  }, []);

  // Automatically advance when the user clicks the highlighted button and navigates to its page!
  useEffect(() => {
    if (!step || step.isFinal) return;
    if (step.expectPage && route.page === step.expectPage) {
      const next = stepIdx + 1;
      if (next < TOUR_STEPS.length) {
        setStepIdx(next);
      } else {
        onComplete();
      }
    }
  }, [route.page, stepIdx]);

  // Measure target button position cleanly (re-measure on resize/scroll/step change)
  useEffect(() => {
    function measure() {
      const el = document.querySelector(step.selector);
      if (el) {
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    }
    measure();
    const t = window.setTimeout(measure, 120);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step.selector, stepIdx]);

  // Allow Escape key to exit cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onComplete();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onComplete]);

  if (!rect) return null;

  const pad = 6;
  const top = Math.max(0, rect.top - pad);
  const left = Math.max(0, rect.left - pad);
  const width = rect.width + pad * 2;
  const height = rect.height + pad * 2;
  const bottom = top + height;
  const right = left + width;

  // Smart coachmark placement (to the right of sidebar items, or below topbar Tour button)
  const isTopBar = rect.top < 72 && rect.left > 260;
  const tooltipStyle: React.CSSProperties = isTopBar
    ? {
        top: Math.min(window.innerHeight - 230, bottom + 14),
        right: Math.max(16, window.innerWidth - right),
      }
    : {
        top: Math.max(16, Math.min(window.innerHeight - 240, top - 10)),
        left: Math.min(window.innerWidth - 350, right + 16),
      };

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* 4 Crisp Non-Blurred Click-Blocking Panels Around the Highlighted Target Button! */}
      {/* Top blocker */}
      <div
        className="fixed left-0 right-0 top-0 bg-[#04070E]/70 pointer-events-auto"
        style={{ height: `${top}px` }}
      />
      {/* Bottom blocker */}
      <div
        className="fixed left-0 right-0 bottom-0 bg-[#04070E]/70 pointer-events-auto"
        style={{ top: `${bottom}px` }}
      />
      {/* Left blocker */}
      <div
        className="fixed left-0 bg-[#04070E]/70 pointer-events-auto"
        style={{ top: `${top}px`, height: `${height}px`, width: `${left}px` }}
      />
      {/* Right blocker */}
      <div
        className="fixed right-0 bg-[#04070E]/70 pointer-events-auto"
        style={{ top: `${top}px`, height: `${height}px`, left: `${right}px` }}
      />

      {/* Glowing Interactive Cutout Ring (pointer-events-none so the real button underneath is 100% clickable!) */}
      <div
        className="fixed rounded-xl border-2 border-sky-400 shadow-[0_0_0_4px_rgba(56,189,248,0.22),0_0_24px_rgba(56,189,248,0.45)] pointer-events-none transition-all duration-200"
        style={{ top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` }}
      />

      {/* Floating Interactive Coachmark Card */}
      <div
        className="fixed w-[328px] rounded-2xl bg-[#0F172A] border border-sky-400/40 shadow-2xl p-4 pointer-events-auto dropdown-pop z-[101]"
        style={tooltipStyle}
      >
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
              {step.isFinal ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <MousePointerClick className="w-4 h-4" />}
            </div>
            <div>
              <div className="text-[10px] font-mono-tc text-sky-400 font-semibold">
                {stepIdx + 1} / {TOUR_STEPS.length}
              </div>
              <h3 className="font-display font-bold text-sm text-white leading-tight">{step.title}</h3>
            </div>
          </div>
          <button
            onClick={onComplete}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
            title="Exit tour"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/30 text-xs font-semibold text-sky-200 mb-2 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>{step.instruction}</span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{step.detail}</p>

        <div className="flex items-center justify-between pt-3 mt-3 border-t border-white/[0.07]">
          <button
            onClick={onComplete}
            className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
          >
            Skip Tour
          </button>

          {step.isFinal ? (
            <button
              onClick={() => {
                onNavigate({ page: 'dashboard' });
                onComplete();
              }}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs flex items-center gap-1 cursor-pointer"
            >
              Finish Tour <CheckCircle2 className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => {
                if (step.expectPage) onNavigate({ page: step.expectPage });
                setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
              }}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-[11px] text-slate-300 flex items-center gap-1 cursor-pointer"
            >
              Next <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

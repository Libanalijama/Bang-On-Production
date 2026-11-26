import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, MousePointerClick, X } from 'lucide-react';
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
    title: 'Open shows',
    instruction: 'Select Shows in the sidebar',
    detail: 'Set each show logo, brand color, and episode list in one place.',
    expectPage: 'shows',
  },
  {
    id: 'episodes',
    selector: '[data-tour="nav-episodes"]',
    title: 'Open episodes',
    instruction: 'Select Episodes in the sidebar',
    detail: 'Every episode follows one 6-stage rail from raw footage to publishing.',
    expectPage: 'episodes',
  },
  {
    id: 'reviews',
    selector: '[data-tour="nav-reviews"]',
    title: 'Open reviews',
    instruction: 'Select Reviews in the sidebar',
    detail: 'Scrub cuts frame by frame, leave timestamp notes or drawings, and approve versions.',
    expectPage: 'reviews',
  },
  {
    id: 'clips',
    selector: '[data-tour="nav-short-form"]',
    title: 'Open clip factory',
    instruction: 'Select Clip factory in the sidebar',
    detail: 'Transcribe speech locally, cut vertical clips with cold-open hooks, and refine them on the timeline.',
    expectPage: 'short-form',
  },
  {
    id: 'publishing',
    selector: '[data-tour="nav-publishing"]',
    title: 'Open publishing',
    instruction: 'Select Publishing in the sidebar',
    detail: 'Connect YouTube, Instagram, or TikTok and schedule approved cuts.',
    expectPage: 'publishing',
  },
  {
    id: 'analytics',
    selector: '[data-tour="nav-analytics"]',
    title: 'Open analytics',
    instruction: 'Select Analytics in the sidebar',
    detail: 'Review views, click-through rate, retention, and publishing streaks.',
    expectPage: 'analytics',
  },
  {
    id: 'done',
    selector: '[data-tour="topbar-tour"]',
    title: 'Walkthrough complete',
    instruction: 'Replay anytime from Tour in the top bar',
    detail: 'Use this walkthrough whenever a new editor or crew member joins the studio.',
    isFinal: true,
  },
];

export function OnboardingTour({ route, onComplete, onNavigate }: Props) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const step = TOUR_STEPS[stepIdx];

  useEffect(() => {
    if (route.page !== 'dashboard') {
      onNavigate({ page: 'dashboard' });
    }
  }, []);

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

  useEffect(() => {
    function measure() {
      const el = document.querySelector(step.selector);
      setRect(el ? el.getBoundingClientRect() : null);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onComplete();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onComplete]);

  if (!rect) return null;

  const pad = 4;
  const top = Math.max(0, rect.top - pad);
  const left = Math.max(0, rect.left - pad);
  const width = rect.width + pad * 2;
  const height = rect.height + pad * 2;
  const bottom = top + height;
  const right = left + width;

  const isTopBar = rect.top < 72 && rect.left > 260;
  const tooltipStyle: React.CSSProperties = isTopBar
    ? {
        top: Math.min(window.innerHeight - 230, bottom + 12),
        right: Math.max(16, window.innerWidth - right),
      }
    : {
        top: Math.max(16, Math.min(window.innerHeight - 240, top - 8)),
        left: Math.min(window.innerWidth - 344, right + 16),
      };

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* Crisp Non-Blurred Click-Blocking Mask */}
      <div className="fixed left-0 right-0 top-0 bg-black/70 pointer-events-auto" style={{ height: `${top}px` }} />
      <div className="fixed left-0 right-0 bottom-0 bg-black/70 pointer-events-auto" style={{ top: `${bottom}px` }} />
      <div className="fixed left-0 bg-black/70 pointer-events-auto" style={{ top: `${top}px`, height: `${height}px`, width: `${left}px` }} />
      <div className="fixed right-0 bg-black/70 pointer-events-auto" style={{ top: `${top}px`, height: `${height}px`, left: `${right}px` }} />

      {/* Clean White Hairline Cutout Ring */}
      <div
        className="fixed rounded-[10px] border border-[#EDEDED]/80 pointer-events-none"
        style={{ top: `${top}px`, left: `${left}px`, width: `${width}px`, height: `${height}px` }}
      />

      {/* Quiet Graphite Coachmark */}
      <div
        className="fixed w-[320px] rounded-[14px] bg-[#19191B] border border-white/[0.12] shadow-2xl shadow-black/70 p-4 pointer-events-auto dropdown-pop z-[101]"
        style={tooltipStyle}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="text-[11px] font-mono-tc text-[#85858B]">
              Step {stepIdx + 1} of {TOUR_STEPS.length}
            </div>
            <h3 className="font-medium text-[15px] text-[#EDEDED] mt-0.5">{step.title}</h3>
          </div>
          <button
            type="button"
            onClick={onComplete}
            className="p-1 rounded-[6px] text-[#85858B] hover:text-[#EDEDED] hover:bg-white/[0.06] cursor-pointer"
            title="Exit tour"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="px-3 py-2 rounded-[8px] bg-[#232325] border border-white/[0.08] text-[12px] font-medium text-[#EDEDED] mb-2.5 flex items-center gap-2">
          {step.isFinal ? (
            <CheckCircle2 className="w-4 h-4 text-[#4CC38A] shrink-0" strokeWidth={1.5} />
          ) : (
            <MousePointerClick className="w-4 h-4 text-[#A1A1A6] shrink-0" strokeWidth={1.5} />
          )}
          <span>{step.instruction}</span>
        </div>

        <p className="text-[13px] text-[#A1A1A6] leading-relaxed">{step.detail}</p>

        <div className="flex items-center justify-between pt-3 mt-3 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onComplete}
            className="text-[12px] text-[#85858B] hover:text-[#EDEDED] cursor-pointer transition-colors"
          >
            Skip tour
          </button>

          {step.isFinal ? (
            <button
              type="button"
              onClick={() => {
                onNavigate({ page: 'dashboard' });
                onComplete();
              }}
              className="h-8 px-3.5 btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              Finish
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (step.expectPage) onNavigate({ page: step.expectPage });
                setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
              }}
              className="h-8 px-3 btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              Next <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

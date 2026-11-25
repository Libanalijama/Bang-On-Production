import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  dotColor?: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  menuDirection?: 'auto' | 'up' | 'down';
  size?: 'sm' | 'md';
}

/**
 * Custom dark-studio dropdown: matches Bang On's UI natively, smooth animation,
 * zero clipping, no checkmarks — uses clean subtle highlight for the selected item.
 */
export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  disabled = false,
  className = '',
  menuDirection = 'auto',
  size = 'md',
}: Props) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggleOpen() {
    if (disabled) return;
    if (!open && wrapRef.current) {
      if (menuDirection === 'up') {
        setOpenUp(true);
      } else if (menuDirection === 'down') {
        setOpenUp(false);
      } else {
        const rect = wrapRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        setOpenUp(spaceBelow < 240 && rect.top > spaceBelow);
      }
    }
    setOpen((o) => !o);
  }

  const pad = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs';

  return (
    <div ref={wrapRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        className={`w-full ${pad} rounded-lg bg-[#0B111E] hover:bg-[#121B2E] border transition flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open ? 'border-sky-400/70 ring-1 ring-sky-400/20' : 'border-white/10'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate text-slate-100">
          {selected?.dotColor && (
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className="truncate">{selected ? selected.label : <span className="text-slate-500">{placeholder}</span>}</span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-sky-400' : ''}`} />
      </button>

      {open && (
        <div
          className={`dropdown-pop absolute z-50 min-w-full w-max max-w-[320px] max-h-64 overflow-y-auto rounded-xl bg-[#0D1526] border border-white/12 shadow-2xl shadow-black/60 p-1.5 ${
            openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } left-0`}
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500">No options</div>
          ) : (
            options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 rounded-lg text-xs text-left flex items-center gap-2 whitespace-nowrap transition cursor-pointer ${
                    active
                      ? 'bg-sky-500/20 text-sky-200 font-medium'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {opt.dotColor && (
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: opt.dotColor }} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

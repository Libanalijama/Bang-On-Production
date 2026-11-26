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

export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select',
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

  const pad = size === 'sm' ? 'h-8 px-2.5 text-[12px]' : 'h-9 px-3 text-[13px]';

  return (
    <div ref={wrapRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        className={`w-full ${pad} rounded-[8px] bg-[#232325] hover:bg-[#2A2A2D] border transition-colors flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open ? 'border-white/[0.22]' : 'border-white/[0.08]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate text-[#EDEDED]">
          {selected?.dotColor && (
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className="truncate">{selected ? selected.label : <span className="text-[#85858B]">{placeholder}</span>}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#85858B] shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-[#EDEDED]' : ''}`}
          strokeWidth={1.5}
        />
      </button>

      {open && (
        <div
          className={`dropdown-pop absolute z-50 min-w-full w-max max-w-[320px] max-h-64 overflow-y-auto rounded-[10px] bg-[#19191B] border border-white/[0.10] shadow-2xl shadow-black/60 p-1 ${
            openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } left-0`}
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-[12px] text-[#85858B]">No options</div>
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
                  className={`w-full px-2.5 py-2 rounded-[6px] text-[13px] text-left flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2A2A2D] text-[#EDEDED] font-medium'
                      : 'text-[#A1A1A6] hover:bg-white/[0.05] hover:text-[#EDEDED]'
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

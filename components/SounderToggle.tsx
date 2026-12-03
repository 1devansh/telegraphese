"use client";

import { useCallback, useRef, useState } from "react";

/**
 * R9.3: optional sounder click. Off by default; the AudioContext is created only on the
 * user's click, so nothing can autoplay. The click is generated in code (no audio file).
 */
export function useSounder() {
  const [on, setOn] = useState(false);
  const ctx = useRef<AudioContext | null>(null);

  const toggle = useCallback(() => {
    setOn((prev) => {
      const next = !prev;
      if (next && !ctx.current) ctx.current = new AudioContext();
      if (next) void ctx.current?.resume();
      return next;
    });
  }, []);

  const click = useCallback(() => {
    const ac = ctx.current;
    if (!on || !ac) return;
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(500, t + 0.02);
    gain.gain.setValueAtTime(0.035, t); // muted
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.035);
  }, [on]);

  return { on, toggle, click };
}

/**
 * `compact`: below the `sm` breakpoint the button becomes an icon-only square. The label
 * stays in the DOM as visually-hidden text, so the accessible name is still "Sounder on/off".
 */
export function SounderToggle({ on, onToggle, compact = false }: { on: boolean; onToggle: () => void; compact?: boolean }) {
  const size = compact ? "h-8 w-8 justify-center px-0 sm:w-auto sm:px-3" : "px-3 py-1.5";
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[2px] border border-wood-edge font-type text-xs tracking-wider text-cream-dim transition-colors hover:border-gas/60 hover:text-cream ${size}`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M2 6h3l4-3v10l-4-3H2z" strokeLinejoin="round" />
        {on ? <path d="M11.5 5.5a3.5 3.5 0 0 1 0 5M13 3.5a6 6 0 0 1 0 9" strokeLinecap="round" /> : <path d="M11 6l4 4M15 6l-4 4" strokeLinecap="round" />}
      </svg>
      <span className={compact ? "max-sm:sr-only" : undefined}>Sounder {on ? "on" : "off"}</span>
    </button>
  );
}

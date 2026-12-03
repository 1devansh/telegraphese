"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "./useReducedMotion";

type Props = {
  /** Full compressed text, or undefined while the wire is still busy. */
  text?: string;
  busy: boolean;
  /** Called roughly once per printed word, for the optional sounder. */
  onTick?: () => void;
};

/** R10.2: prints the compressed message onto a paper tape. */
export function TickerTape({ text, busy, onTick }: Props) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (!text) {
      setShown(0);
      return;
    }
    if (reduced) {
      setShown(text.length);
      return;
    }
    // Print the whole tape in about 2.4 s regardless of length.
    const step = Math.max(1, Math.ceil(text.length / 150));
    let n = 0;
    let lastTick = 0;
    const timer = setInterval(() => {
      n = Math.min(text.length, n + step);
      setShown(n);
      const now = performance.now();
      if (onTick && now - lastTick > 70 && /\s/.test(text[n - 1] ?? "")) {
        lastTick = now;
        onTick();
      }
      if (n >= text.length) clearInterval(timer);
    }, 16);
    return () => clearInterval(timer);
  }, [text, reduced, onTick]);

  const printing = !!text && shown < text.length;

  return (
    <section aria-labelledby="tape-title" className="slip-in">
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <h2 id="tape-title" className="font-type text-lg tracking-wide text-cream">
          Ticker tape
        </h2>
        <p className="text-sm text-cream-dim">The message in telegraphese, as the model would receive it.</p>
      </div>
      <div className="tape max-h-80 overflow-y-auto py-3 pr-4 font-type text-[0.95rem] leading-relaxed">
        {text ? (
          <>
            <p className="sr-only">{text}</p>
            <p aria-hidden="true" className="whitespace-pre-wrap break-words">
              {text.slice(0, shown)}
              {printing && <span className="tape-caret" />}
            </p>
          </>
        ) : (
          <p className="text-ink-soft">
            {busy ? "Wiring the message" : "Tape is blank. File a telegram to start the wire."}
            {busy && <span className="tape-caret" aria-hidden="true" />}
          </p>
        )}
      </div>
    </section>
  );
}

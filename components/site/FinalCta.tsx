"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { toMorse } from "@/lib/client/morse";
import { useReducedMotion } from "../useReducedMotion";
import { scrollToId } from "./SmoothScroll";
import { SplitWords } from "./SplitWords";
import { useReveal } from "./useReveal";

const STOP_CODE = toMorse("STOP STOP STOP STOP");

/** The Morse for repeated STOPs; each mark pulses in turn like a key being worked. Decorative. */
function MorseLine() {
  let n = 0;
  return (
    <div className="fc-morse" aria-hidden="true">
      {[...STOP_CODE].map((ch, i) => {
        if (ch === "/") return <span key={i} className="w-7 shrink-0" />;
        if (ch === " ") return <span key={i} className="w-2 shrink-0" />;
        const delay = `${(n++ * 0.09).toFixed(2)}s`;
        return <span key={i} className={ch === "." ? "morse-dot fc-mark" : "morse-dash fc-mark"} style={{ animationDelay: delay }} />;
      })}
    </div>
  );
}

export function FinalCta() {
  const root = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  useReveal(root);

  // Gas-lamp glow drifts after the pointer: rAF-throttled, eased, fine pointers only.
  useEffect(() => {
    const el = root.current;
    if (!el || reduced || !window.matchMedia("(pointer: fine)").matches) return;
    let frame = 0;
    let tx = 50;
    let ty = 40;
    let x = tx;
    let y = ty;
    const step = () => {
      x += (tx - x) * 0.06;
      y += (ty - y) * 0.06;
      el.style.setProperty("--gx", `${x.toFixed(2)}%`);
      el.style.setProperty("--gy", `${y.toFixed(2)}%`);
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.05 ? requestAnimationFrame(step) : 0;
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width) * 100;
      ty = ((e.clientY - r.top) / r.height) * 100;
      if (!frame) frame = requestAnimationFrame(step);
    };
    el.addEventListener("pointermove", onMove);
    return () => {
      el.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
      el.style.removeProperty("--gx");
      el.style.removeProperty("--gy");
    };
  }, [reduced]);

  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToId("office");
  };

  return (
    <section ref={root} id="open" aria-labelledby="open-title" className="fc-band relative isolate overflow-hidden border-t border-walnut-edge">
      <div className="mx-auto flex max-w-[88rem] flex-col items-center px-4 py-32 text-center sm:px-6 sm:py-44 lg:px-10">
        <p className="eyebrow reveal-fade">Station open</p>
        <SplitWords
          as="h2"
          id="open-title"
          text="The wire is open."
          italicWords={["open."]}
          accentClassName="italic text-gas"
          className="reveal-heading mt-6 font-display text-[clamp(3rem,9vw,8rem)] font-light leading-[0.92] tracking-[-0.03em] text-cream"
        />
        <div className="reveal-fade mt-10 w-full max-w-[40rem] overflow-hidden">
          <MorseLine />
        </div>
        <a
          href="#office"
          onClick={go}
          className="reveal-fade btn-charge mt-12 px-8 py-4 font-mono text-sm font-medium uppercase tracking-[0.18em]"
        >
          Send a telegram
          <span aria-hidden="true">&rarr;</span>
        </a>
      </div>
    </section>
  );
}

"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useRef, type MouseEvent } from "react";
import { toMorse } from "@/lib/client/morse";
import { HeroCanvas } from "../hero/HeroCanvas";
import { prefersReducedMotion } from "../useReducedMotion";
import { registerGsap, scrollToId } from "./SmoothScroll";
import { SplitWords } from "./SplitWords";

registerGsap();

const MARQUEE_TEXT = "SEND FEWER TOKENS STOP";
const MARQUEE_CODE = toMorse(MARQUEE_TEXT);

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")";

/** Brass dots and dashes for one Morse string. Decorative only. */
function MorseGlyphs({ code }: { code: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 pr-10">
      {[...code].map((ch, i) => {
        if (ch === ".") return <span key={i} className="morse-dot" />;
        if (ch === "-") return <span key={i} className="morse-dash" />;
        if (ch === "/") return <span key={i} className="w-6" />;
        return <span key={i} className="w-2" />;
      })}
      <span className="pl-6 font-mono text-[0.7rem] tracking-[0.3em] text-brass/70">{MARQUEE_TEXT}</span>
    </span>
  );
}

export function Hero() {
  const root = useRef<HTMLElement>(null);

  // Intro: SSR markup is the final state; GSAP only sets start states after mount.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
      tl.from(".hero-eyebrow", { y: 16, autoAlpha: 0, duration: 0.9 })
        .from(".hero-title .split-word", { yPercent: 110, duration: 1.2, stagger: 0.07 }, "-=0.55")
        .from(".hero-fade", { y: 20, autoAlpha: 0, duration: 0.9, stagger: 0.1 }, "-=0.8")
        .from(".hero-marquee", { autoAlpha: 0, duration: 1.4 }, "-=0.6");
    },
    { scope: root },
  );

  const go = (id: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToId(id);
  };

  return (
    <section ref={root} id="top" aria-labelledby="hero-title" className="relative isolate flex min-h-svh flex-col overflow-hidden">
      {/* 1. Poster: gaslight on night, vignette, grain. */}
      <div aria-hidden="true" className="absolute inset-0 -z-30 bg-night">
        <div
          className="absolute inset-0"
          style={{
            background: [
              "radial-gradient(ellipse 55% 45% at 78% 28%, rgb(240 179 94 / 0.22), transparent 70%)",
              "radial-gradient(ellipse 35% 30% at 82% 22%, rgb(240 179 94 / 0.18), transparent 65%)",
              "radial-gradient(ellipse 60% 50% at 12% 85%, rgb(201 162 74 / 0.08), transparent 70%)",
              "radial-gradient(ellipse 30% 25% at 70% 60%, rgb(126 242 224 / 0.05), transparent 70%)",
            ].join(", "),
          }}
        />
        <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse 120% 90% at 50% 40%, transparent 45%, rgb(0 0 0 / 0.75) 100%)" }} />
        <div className="absolute inset-0 opacity-[0.06] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
      </div>

      {/* 2. The 3D scene (lazy-loaded; renders nothing without WebGL or with reduced motion). */}
      <div className="absolute inset-0 -z-20">
        <HeroCanvas />
      </div>

      {/* 2b. Legibility scrim over the scene, under the text column. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background: [
            "radial-gradient(ellipse 42% 38% at 24% 72%, rgb(11 9 7 / 0.6), transparent 72%)",
            "linear-gradient(90deg, rgb(11 9 7 / 0.7) 0%, rgb(11 9 7 / 0.55) 28%, rgb(11 9 7 / 0.25) 44%, transparent 55%)",
          ].join(", "),
        }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-night/45 md:hidden" />

      {/* 3. Blend into the next section. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-56 bg-linear-to-b from-transparent to-night" />

      <div className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col justify-end px-4 pb-36 pt-32 sm:px-6 sm:pb-40 lg:px-10">
        <div className="max-w-[66rem]">
          <p className="hero-eyebrow eyebrow">Telegraphese Office · Est. 1865 · Reopened 2026</p>
          <SplitWords
            as="h1"
            id="hero-title"
            text={"Every word costs.\nSend fewer."}
            italicWords={["costs.", "fewer."]}
            accentClassName="italic text-gas"
            className="hero-title mt-6 font-display text-[clamp(3.5rem,10vw,10rem)] font-light leading-[0.9] tracking-[-0.03em] text-cream"
          />
          <p className="hero-fade mt-8 max-w-[52ch] text-[1.0625rem] leading-relaxed text-cream-dim sm:text-lg">
            Telegrams were billed by the word, so senders cut every word they could. Tokens are billed the same way. This
            office compresses your prompt, reads it back blind, audits every sentence and restores anything that lost
            meaning.
          </p>
          <div className="hero-fade mt-10 flex flex-wrap items-center gap-x-8 gap-y-5">
            <a href="#office" onClick={go("office")} className="btn-charge px-7 py-4 font-mono text-sm font-medium uppercase tracking-[0.18em]">
              Send a telegram
              <span aria-hidden="true">&rarr;</span>
            </a>
            <a href="#how" onClick={go("how")} className="link-wire font-mono text-sm uppercase tracking-[0.18em] text-cream-dim">
              How the read-back works
            </a>
          </div>
        </div>
      </div>

      {/* Morse marquee. */}
      <div aria-hidden="true" className="hero-marquee absolute inset-x-0 bottom-8 overflow-hidden border-y border-walnut-edge/60 py-3">
        <div className="marquee">
          {[0, 1].map((half) => (
            <span key={half} className="flex shrink-0">
              {[0, 1, 2].map((n) => (
                <MorseGlyphs key={n} code={MARQUEE_CODE} />
              ))}
            </span>
          ))}
        </div>
      </div>

      {/* Scroll cue. */}
      <div aria-hidden="true" className="hero-fade absolute bottom-24 right-4 hidden flex-col items-center gap-3 sm:right-6 sm:flex lg:right-10">
        <span className="font-mono text-[0.65rem] tracking-[0.3em] text-cream-dim [writing-mode:vertical-rl]">SCROLL</span>
        <span className="scroll-cue-line block h-14 w-px bg-walnut-edge" />
      </div>
    </section>
  );
}

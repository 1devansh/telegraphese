"use client";

import { useRef, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { emitKey } from "@/lib/client/keyBus";
import { toMorse } from "@/lib/client/morse";
import { HeroCanvas } from "../hero/HeroCanvas";
import { KeyHint, ReceivedTape } from "../hero/ReceivedTape";
import { scrollToId } from "./SmoothScroll";
import { SplitWords } from "./SplitWords";

const MARQUEE_TEXT = "SEND FEWER TOKENS STOP";
const MARQUEE_CODE = toMorse(MARQUEE_TEXT);

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")";

/**
 * Poster gradients laid out like the 3D frame, so the scene's arrival reads as a brightening.
 * Wide: moonlit window up-right, banker's lamp lower-right, gas lamp at far left, desk band below.
 */
const POSTER_WIDE = [
  "radial-gradient(ellipse 16% 24% at 65% 21%, rgb(143 179 201 / 0.2), transparent 70%)",
  "radial-gradient(ellipse 34% 40% at 66% 24%, rgb(143 179 201 / 0.07), transparent 70%)",
  "radial-gradient(ellipse 22% 26% at 88% 50%, rgb(240 179 94 / 0.26), transparent 70%)",
  "radial-gradient(ellipse 40% 38% at 82% 58%, rgb(240 179 94 / 0.1), transparent 72%)",
  "radial-gradient(ellipse 14% 22% at 8% 54%, rgb(233 168 92 / 0.12), transparent 70%)",
  "linear-gradient(0deg, rgb(5 4 3 / 0.75) 0%, rgb(5 4 3 / 0.55) 26%, transparent 32%)",
].join(", ");

/** Narrow: instruments in the top third, window glow at the top edge, desk and text below. */
const POSTER_SLIM = [
  "radial-gradient(ellipse 40% 14% at 72% 2%, rgb(143 179 201 / 0.18), transparent 70%)",
  "radial-gradient(ellipse 34% 14% at 84% 17%, rgb(240 179 94 / 0.26), transparent 70%)",
  "radial-gradient(ellipse 70% 20% at 55% 26%, rgb(240 179 94 / 0.1), transparent 72%)",
  "linear-gradient(180deg, transparent 32%, rgb(5 4 3 / 0.6) 42%, rgb(5 4 3 / 0.75) 100%)",
].join(", ");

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

/** Start delay for a `.hero-fade` element in the CSS intro. */
const fadeDelay = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;

export function Hero() {
  // The intro is CSS (globals.css, "Hero intro"): it plays from the first paint, not after hydration.
  const go = (id: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToId(id);
  };

  // Keyboard (and pointer) practice on the telegraph key: same key bus as the 3D key.
  const practising = useRef(false);
  const keyDown = () => {
    if (practising.current) return;
    practising.current = true;
    emitKey({ type: "down", t: performance.now() });
  };
  const keyUp = () => {
    if (!practising.current) return;
    practising.current = false;
    emitKey({ type: "up", t: performance.now() });
  };
  const isKeyingKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";

  return (
    <section id="top" aria-labelledby="hero-title" className="relative isolate flex min-h-svh flex-col overflow-hidden">
      {/* 1. Poster: the scene's lights on night, vignette, grain. */}
      <div aria-hidden="true" className="absolute inset-0 -z-30 bg-night">
        <div className="absolute inset-0 hidden md:block" style={{ background: POSTER_WIDE }} />
        <div className="absolute inset-0 md:hidden" style={{ background: POSTER_SLIM }} />
        <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse 120% 90% at 50% 40%, transparent 45%, rgb(0 0 0 / 0.75) 100%)" }} />
        <div className="absolute inset-0 opacity-[0.06] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
      </div>

      {/* 2. The 3D scene (lazy-loaded; renders nothing without WebGL or with reduced motion). */}
      <div className="absolute inset-0 -z-20">
        <HeroCanvas />
      </div>

      {/* 2b. Legibility scrims. Wide: under the left text column. Narrow: the lower part, under the text. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 hidden md:block"
        style={{
          background: [
            "radial-gradient(ellipse 42% 38% at 24% 72%, rgb(11 9 7 / 0.6), transparent 72%)",
            "linear-gradient(90deg, rgb(11 9 7 / 0.7) 0%, rgb(11 9 7 / 0.55) 28%, rgb(11 9 7 / 0.25) 44%, transparent 55%)",
          ].join(", "),
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 md:hidden"
        style={{
          background:
            "linear-gradient(180deg, transparent 35%, rgb(11 9 7 / 0.55) 46%, rgb(11 9 7 / 0.88) 60%, rgb(11 9 7) 70%)",
        }}
      />

      {/* 3. Blend into the next section. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-56 bg-linear-to-b from-transparent to-night" />

      <div className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col justify-end px-4 pb-14 pt-[34svh] sm:px-6 md:pb-40 md:pt-32 lg:px-10">
        <div className="max-w-[66rem]">
          <p className="hero-eyebrow eyebrow">Telegraphese Office · Est. 1865 · Reopened 2026</p>
          <SplitWords
            as="h1"
            id="hero-title"
            text={"Every word costs.\nSend fewer."}
            italicWords={["costs.", "fewer."]}
            accentClassName="italic text-gas"
            className="hero-title mt-3 font-display text-[clamp(2.75rem,12vw,10rem)] font-light leading-[0.9] tracking-[-0.03em] text-cream md:mt-6 md:text-[clamp(3.5rem,10vw,10rem)]"
          />
          <p
            className="hero-fade mt-4 max-w-[52ch] text-base leading-normal text-cream-dim md:mt-8 md:text-lg md:leading-relaxed"
            style={fadeDelay(0.4)}
          >
            Telegrams were billed by the word, so senders cut every word they could. Tokens are billed the same way. This
            office compresses your prompt, reads it back blind, audits every sentence and restores anything that lost
            meaning.
          </p>
          <div className="hero-fade mt-5 flex flex-wrap items-center gap-x-8 gap-y-3 md:mt-10 md:gap-y-5" style={fadeDelay(0.45)}>
            <a
              href="#office"
              onClick={go("office")}
              className="btn-charge px-6 py-3.5 font-mono text-sm font-medium uppercase tracking-[0.18em] md:px-7 md:py-4"
            >
              Send a telegram
              <span aria-hidden="true">&rarr;</span>
            </a>
            <a href="#how" onClick={go("how")} className="link-wire font-mono text-sm uppercase tracking-[0.18em] text-cream-dim">
              How the read-back works
            </a>
            <button
              type="button"
              className="sr-only touch-none select-none border border-brass/60 bg-soot px-4 py-2.5 font-mono text-xs uppercase tracking-[0.18em] text-brass focus:not-sr-only"
              onKeyDown={(e) => {
                if (!isKeyingKey(e)) return;
                e.preventDefault();
                if (!e.repeat) keyDown();
              }}
              onKeyUp={(e) => {
                if (!isKeyingKey(e)) return;
                e.preventDefault();
                keyUp();
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                keyDown();
              }}
              onPointerUp={keyUp}
              onPointerCancel={keyUp}
              onBlur={keyUp}
              onClick={(e) => e.preventDefault()}
            >
              Practise the telegraph key (hold Space)
            </button>
          </div>
        </div>
      </div>

      {/* The telegraph key's hint, and what the visitor keys on it, printed on a paper tape. */}
      <ReceivedTape />
      <KeyHint />

      {/* Morse marquee. */}
      <div aria-hidden="true" className="hero-marquee absolute inset-x-0 bottom-3 overflow-hidden border-y border-walnut-edge/60 py-2 md:bottom-8 md:py-3">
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
      <div
        aria-hidden="true"
        className="hero-fade absolute bottom-24 right-4 hidden flex-col items-center gap-3 sm:right-6 md:flex lg:right-10"
        style={fadeDelay(0.5)}
      >
        <span className="font-mono text-[0.65rem] tracking-[0.3em] text-cream-dim [writing-mode:vertical-rl]">SCROLL</span>
        <span className="scroll-cue-line block h-14 w-px bg-walnut-edge" />
      </div>
    </section>
  );
}

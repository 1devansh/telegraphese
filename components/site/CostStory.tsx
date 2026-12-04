"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Fragment, useRef } from "react";
import { registerGsap } from "./SmoothScroll";
import { SplitWords } from "./SplitWords";
import { MOTION_OK, useReveal } from "./useReveal";

registerGsap();

const ORIGINAL =
  "Could you please make sure that you always reply to the customer in a friendly and helpful tone, and remember that refunds are allowed within 30 days?";
const TELEGRAM = "REPLY FRIENDLY HELPFUL STOP REFUNDS WITHIN 30 DAYS STOP";

/** Kept words and their telegraph form. Every other word is filler. */
const KEEP: Readonly<Record<string, string>> = {
  reply: "REPLY",
  friendly: "FRIENDLY",
  helpful: "HELPFUL",
  refunds: "REFUNDS",
  within: "WITHIN",
  "30": "30",
  "days?": "DAYS",
};
/** A STOP is sent after these original words. */
const STOP_AFTER = new Set(["tone,", "days?"]);

type Token = { kind: "fill"; text: string } | { kind: "keep"; text: string; caps: string } | { kind: "stop" };

const TOKENS: Token[] = ORIGINAL.split(" ").flatMap((word): Token[] => {
  const caps = KEEP[word];
  const own: Token = caps ? { kind: "keep", text: word, caps } : { kind: "fill", text: word };
  return STOP_AFTER.has(word) ? [own, { kind: "stop" }] : [own];
});

const START_WORDS = ORIGINAL.split(" ").length; // 27
const END_WORDS = TELEGRAM.split(" ").length; // 9

/** A hand-drawn red ink stroke across a filler word. */
function Strike() {
  return (
    <svg className="cs-strike" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M1 8.2 C 18 5.4, 34 7.8, 52 6.1 S 84 4.6, 99 5.6" />
    </svg>
  );
}

function Counter() {
  return (
    <div className="cs-counter" aria-hidden="true">
      <span className="cs-count font-mono">{END_WORDS}</span>
      <span className="eyebrow">words</span>
    </div>
  );
}

export function CostStory() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  useGSAP(
    (_context, contextSafe) => {
      let cancelled = false;
      const build = contextSafe!(() => {
        if (cancelled) return;
        const section = root.current;
        if (!section) return;
        const q = gsap.utils.selector(section);
        const countEl = section.querySelector<HTMLElement>(".cs-count");
        const mm = gsap.matchMedia();
        mm.add({ motion: MOTION_OK, desktop: "(min-width: 768px)" }, (ctx) => {
          const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
          if (!motion) return;

          // Swap the static final-state card for the morphing line.
          gsap.set(q(".cs-static"), { display: "none" });
          gsap.set(q(".cs-live"), { display: "block" });

          const proxy = { n: START_WORDS };
          const render = () => {
            if (countEl) countEl.textContent = String(Math.round(proxy.n));
          };
          render();

          const tl = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: desktop
              ? {
                  trigger: section,
                  // The section is content-sized, so centre it while pinned; fall back to the
                  // top when it is taller than the viewport. Pin length is unchanged.
                  start: () => (section.offsetHeight > window.innerHeight ? "top top" : "center center"),
                  end: "+=150%",
                  pin: true,
                  scrub: 0.8,
                  refreshPriority: 1,
                }
              : { trigger: q(".cs-card")[0], start: "top 80%", end: "bottom 30%", scrub: 0.8 },
          });

          // 1. Red ink strikes, one filler word after another.
          tl.from(q(".cs-live .cs-strike"), { scaleX: 0, duration: 0.4, stagger: 0.16, ease: "power2.out" }, 0);

          // 2. Collapse fillers left to right, slot in the STOPs, tick the counter.
          let at = tl.duration() + 0.3;
          let count = START_WORDS;
          q(".cs-live [data-tok]").forEach((el) => {
            const kind = (el as HTMLElement).dataset.tok;
            if (kind === "fill") {
              tl.to(el, { width: 0, marginRight: 0, letterSpacing: "-0.12em", autoAlpha: 0, duration: 0.45, ease: "power2.inOut" }, at);
              count -= 1;
            } else if (kind === "stop") {
              tl.from(el, { width: 0, marginRight: 0, autoAlpha: 0, duration: 0.45, ease: "power2.inOut" }, at);
              count += 1;
            } else return;
            tl.to(proxy, { n: count, duration: 0.2, onUpdate: render }, at);
            at += 0.22;
          });

          // 3. The surviving words reset in telegraph caps.
          at += 0.4;
          tl.to(q(".cs-live .cs-lo"), { autoAlpha: 0, yPercent: -40, duration: 0.5, stagger: 0.1, ease: "power2.in" }, at);
          tl.from(q(".cs-live .cs-hi"), { autoAlpha: 0, yPercent: 50, duration: 0.5, stagger: 0.1, ease: "expo.out" }, at + 0.15);

          // 4. The read-back stamp lands.
          at = tl.duration() + 0.2;
          tl.from(q(".cs-stamp"), { autoAlpha: 0, scale: desktop ? 1.8 : 1.25, rotation: -18, duration: 0.5, ease: "expo.out" }, at);
          tl.from(q(".cs-caption"), { autoAlpha: 0, y: 14, duration: 0.5, ease: "expo.out" }, at + 0.25);
          tl.to({}, { duration: 0.6 }); // hold the finished telegram before unpinning

          return () => {
            if (countEl) countEl.textContent = String(END_WORDS);
          };
        });
      });

      // Widths are recorded when the timeline is built, so wait for the real fonts.
      if (document.fonts?.ready) void document.fonts.ready.then(build);
      else build();
      return () => {
        cancelled = true;
      };
    },
    { scope: root },
  );

  return (
    <section ref={root} id="story" aria-labelledby="story-title" className="cs-section relative">
      <div className="mx-auto grid max-w-[88rem] items-center gap-14 px-4 py-24 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-10 lg:gap-20 lg:px-10">
        <div>
          <p className="eyebrow reveal-fade">1865 &rarr; 2026</p>
          <SplitWords
            as="h2"
            id="story-title"
            text={"Telegrams were billed by the word.\nTokens are billed the same way."}
            italicWords={["word.", "same", "way."]}
            accentClassName="italic text-gas"
            className="reveal-heading mt-5 max-w-[16ch] font-display text-[clamp(2.4rem,5.2vw,4.75rem)] font-light leading-[0.98] tracking-[-0.02em] text-cream"
          />
          <p className="reveal-fade mt-8 max-w-[46ch] text-[1.0625rem] leading-relaxed text-cream-dim sm:text-lg">
            Senders cut every word they could. The office would, for a fee, read the message back to prove it arrived
            intact. This office does both for your prompts.
          </p>
        </div>

        <div className="reveal-fade flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
          <Counter />
          <div className="min-w-0 flex-1">
            <figure className="cs-card paper relative px-6 pb-16 pt-6 sm:px-9 sm:pt-8">
              <div className="flex items-center justify-between gap-4 border-b border-rule pb-3">
                <span className="font-mono text-[0.7rem] uppercase tracking-[0.18em] text-ink-soft">Telegram</span>
                <span className="cs-tag font-mono">Illustration</span>
              </div>

              <p className="sr-only">
                Original, {START_WORDS} words: {ORIGINAL} Sent as a telegram, {END_WORDS} words: {TELEGRAM}
              </p>

              {/* No JS / reduced motion: the original with fillers struck, then the telegram. */}
              <div className="cs-static" aria-hidden="true">
                <p className="cs-line mt-5">
                  {TOKENS.map((t, i) =>
                    t.kind === "stop" ? null : (
                      <Fragment key={i}>
                        {t.kind === "fill" ? (
                          <span className="cs-word cs-struck">
                            {t.text}
                            <Strike />
                          </span>
                        ) : (
                          <span className="cs-word">{t.text}</span>
                        )}{" "}
                      </Fragment>
                    ),
                  )}
                </p>
                <div className="mt-6 border-t border-dashed border-rule pt-4">
                  <p className="font-mono text-[0.7rem] uppercase tracking-[0.18em] text-ink-soft">Sent as</p>
                  <p className="mt-2 font-type text-[1.3rem] leading-[1.6] tracking-[0.04em] text-ink">{TELEGRAM}</p>
                </div>
              </div>

              {/* Motion: one line that is struck, collapses and resets in caps. */}
              <p className="cs-live cs-line mt-5" aria-hidden="true">
                {TOKENS.map((t, i) => {
                  if (t.kind === "stop")
                    return (
                      <span key={i} data-tok="stop" className="cs-word cs-tok cs-stop font-type">
                        STOP
                      </span>
                    );
                  if (t.kind === "fill")
                    return (
                      <span key={i} data-tok="fill" className="cs-word cs-tok">
                        {t.text}
                        <Strike />
                      </span>
                    );
                  return (
                    <span key={i} data-tok="keep" className="cs-word cs-tok cs-keep">
                      <span className="cs-lo">{t.text}</span>
                      <span className="cs-hi font-type">{t.caps}</span>
                    </span>
                  );
                })}
              </p>

              <span className="cs-stamp stamp font-type" aria-hidden="true">
                READ BACK &#10003;
              </span>
            </figure>
            <p className="cs-caption mt-5 max-w-[44ch] font-mono text-[0.8rem] leading-relaxed tracking-[0.04em] text-cream-dim">
              Then the office reads it back to check the 30 days survived.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

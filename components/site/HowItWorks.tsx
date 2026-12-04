"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useRef } from "react";
import { registerGsap } from "./SmoothScroll";
import { SplitWords } from "./SplitWords";
import { ENTER, MOTION_OK, useReveal } from "./useReveal";

registerGsap();

const STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "File",
    body: "Your text is split into numbered segments by plain code: sentences, list items, headings. Code blocks stay whole.",
  },
  {
    title: "Compress",
    body: "The model rewrites each segment in telegraph style, keeping every number, name, rule and identifier.",
  },
  {
    title: "Read back",
    body: "A second call decodes the telegraphese into plain English without ever seeing your original.",
  },
  {
    title: "Audit",
    body: "A judge compares each original segment with its read-back: SAFE, RISKY or LOST, with a reason.",
  },
  {
    title: "Restore",
    body: "Only SAFE segments that are actually shorter are sent compressed. Everything else goes in your words.",
  },
];

/** Line on the viewport a step must cross to light up. */
const LIGHT_AT = "top 60%";

export function HowItWorks() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  useGSAP(
    () => {
      const section = root.current;
      if (!section) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const steps = [...section.querySelectorAll<HTMLElement>(".how-step")];
        steps.forEach((step, i) => {
          const row = step.querySelector(".how-row");
          if (row) {
            gsap.from(row, {
              y: 24,
              autoAlpha: 0,
              duration: ENTER.duration,
              ease: ENTER.ease,
              scrollTrigger: { trigger: step, start: ENTER.start, once: true },
            });
          }
          // The wire segment above this step's terminal: the lead-in for the first, else the previous step's.
          const fill = i === 0 ? step.querySelector(".how-lead .how-fill") : steps[i - 1].querySelector(".how-seg .how-fill");
          if (fill) {
            gsap.fromTo(
              fill,
              { scaleY: 0 },
              { scaleY: 1, ease: "none", scrollTrigger: { trigger: step, start: "top 88%", end: LIGHT_AT, scrub: true } },
            );
          }
          // Markup is lit (final state); dim it now and light it as the row crosses 60%.
          gsap.set(step, { attr: { "data-lit": "false" } });
          ScrollTrigger.create({
            trigger: step,
            start: LIGHT_AT,
            end: "max",
            onToggle: (self) => {
              step.dataset.lit = self.isActive ? "true" : "false";
            },
            // Covers loading (or resizing) with the step already past the line.
            onRefresh: (self) => {
              step.dataset.lit = self.scroll() >= self.start ? "true" : "false";
            },
          });
        });
      });
    },
    { scope: root },
  );

  return (
    <section ref={root} id="how" aria-labelledby="how-title" className="relative px-4 py-28 sm:px-6 sm:py-36 lg:px-10">
      <div className="mx-auto max-w-[52rem]">
        <p className="eyebrow reveal-fade">How it works &middot; Five stations</p>
        <SplitWords
          as="h2"
          id="how-title"
          text="How the read-back works"
          italicWords={["read-back"]}
          accentClassName="italic text-gas"
          className="reveal-heading mt-5 max-w-[16ch] font-display text-[clamp(2.5rem,6vw,5.5rem)] font-light leading-[0.95] tracking-[-0.02em] text-cream"
        />

        <ol className="how-list mt-20">
          {STEPS.map((s, i) => (
            <li key={s.title} className="how-step" data-lit="true">
              {i === 0 && (
                <span className="how-lead how-wire" aria-hidden="true">
                  <span className="how-fill" />
                </span>
              )}
              {i < STEPS.length - 1 && (
                <span className="how-seg how-wire" aria-hidden="true">
                  <span className="how-fill" />
                </span>
              )}
              <span className="how-terminal" aria-hidden="true" />
              <div className="how-row">
                <span className="how-num font-display" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <h3 className="how-title font-display">
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.title}
                  </h3>
                  <p className="how-body">{s.body}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>

        <p className="reveal-fade mt-6 max-w-[56ch] border-l border-brass/50 pl-6 text-[1.0625rem] leading-relaxed text-cream sm:text-lg">
          The final message is never longer than your original, and the receipt shows real token counts and dollars for
          your text, not a headline claim.
        </p>
      </div>
    </section>
  );
}

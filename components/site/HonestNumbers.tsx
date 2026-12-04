"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { useRef } from "react";
import { registerGsap } from "./SmoothScroll";
import { ENTER, MOTION_OK, useReveal } from "./useReveal";

registerGsap();

const PRINCIPLES: ReadonlyArray<{ key: string; rest: string; body: string }> = [
  {
    key: "Counted,",
    rest: "not estimated.",
    body: "Every token figure comes from Claude's own token counter (messages.countTokens) run on your actual text.",
  },
  {
    key: "Judged,",
    rest: "not guaranteed.",
    body: "Fidelity is labelled LLM-judged, segment by segment. There is no universal accuracy percentage.",
  },
  {
    key: "Never longer",
    rest: "than you wrote.",
    body: "Anything RISKY or LOST goes back in your original words, and if the joined message would cost more, your original is sent unchanged.",
  },
];

export function HonestNumbers() {
  const root = useRef<HTMLElement>(null);
  useReveal(root);

  useGSAP(
    () => {
      const section = root.current;
      if (!section) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        section.querySelectorAll<HTMLElement>(".hn-row").forEach((row) => {
          const tl = gsap.timeline({
            defaults: { ease: ENTER.ease },
            scrollTrigger: { trigger: row, start: ENTER.start, once: true },
          });
          tl.from(row.querySelector(".hn-rule"), { scaleX: 0, duration: 1.1 }, 0)
            .from(row.querySelector(".hn-index"), { autoAlpha: 0, y: 10, duration: 0.8 }, 0.1)
            .fromTo(
              row.querySelector(".hn-statement"),
              { clipPath: "inset(0% 100% -12% 0%)" },
              { clipPath: "inset(0% 0% -12% 0%)", duration: 1.1 },
              0.15,
            )
            .from(row.querySelector(".hn-body"), { autoAlpha: 0, y: 16, duration: ENTER.duration }, 0.55);
        });
      });
    },
    { scope: root },
  );

  return (
    <section ref={root} id="honest" aria-labelledby="honest-title" className="relative px-4 py-28 sm:px-6 sm:py-36 lg:px-10">
      <div className="mx-auto max-w-[88rem]">
        <h2 id="honest-title" className="eyebrow reveal-fade">
          Honest numbers
        </h2>
        <ul className="mt-14">
          {PRINCIPLES.map((p, i) => (
            <li key={p.key} className="hn-row relative grid gap-x-10 gap-y-5 pb-14 pt-8 md:grid-cols-[4rem_minmax(0,1fr)] lg:grid-cols-[5rem_minmax(0,1.5fr)_minmax(0,1fr)] lg:items-end">
              <span className="hn-rule" aria-hidden="true" />
              <span className="hn-index font-mono text-xs tracking-[0.18em] text-brass" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <p className="hn-statement font-display text-[clamp(2.5rem,6.5vw,6.25rem)] font-light leading-[0.95] tracking-[-0.025em] text-cream">
                <em className="italic text-gas">{p.key}</em> {p.rest}
              </p>
              <p className="hn-body max-w-[44ch] text-[1.0625rem] leading-relaxed text-cream-dim md:col-start-2 lg:col-start-auto lg:pb-3">
                {p.body}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

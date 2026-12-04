"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import type { RefObject } from "react";
import { registerGsap } from "./SmoothScroll";

registerGsap();

/** Media query under which scroll choreography runs. Everything else gets the final state. */
export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/** The one entrance every section uses: curve, length and the viewport line that starts it. */
export const ENTER = {
  ease: "expo.out",
  duration: 0.9,
  start: "top 85%",
} as const;

/**
 * Shared entrance for the story sections. Inside `scope`:
 * - `.reveal-heading` (a SplitWords heading): words rise out of their masks, stagger 0.06.
 * - `.reveal-fade`: fades up just after.
 * Both use ENTER (expo.out, starting at `top 85%`). The markup is the final state; GSAP only sets
 * start states after mount and only when motion is allowed, so no-JS and reduced-motion readers
 * see everything. Reverted on unmount (useGSAP).
 */
export function useReveal(scope: RefObject<HTMLElement | null>): void {
  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        root.querySelectorAll<HTMLElement>(".reveal-heading").forEach((heading) => {
          gsap.from(heading.querySelectorAll(".split-word"), {
            yPercent: 110,
            duration: 1.1,
            ease: ENTER.ease,
            stagger: 0.06,
            scrollTrigger: { trigger: heading, start: ENTER.start, once: true },
          });
        });
        root.querySelectorAll<HTMLElement>(".reveal-fade").forEach((el) => {
          gsap.from(el, {
            y: 24,
            autoAlpha: 0,
            duration: ENTER.duration,
            delay: 0.2,
            ease: ENTER.ease,
            scrollTrigger: { trigger: el, start: ENTER.start, once: true },
          });
        });
      });
    },
    { scope },
  );
}

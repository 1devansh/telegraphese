"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import type { RefObject } from "react";
import { registerGsap } from "./SmoothScroll";

registerGsap();

/** Media query under which scroll choreography runs. Everything else gets the final state. */
export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/**
 * Shared entrance for the story sections. Inside `scope`:
 * - `.reveal-heading` (a SplitWords heading): words rise out of their masks, stagger 0.06, expo.out.
 * - `.reveal-fade`: fades up shortly after.
 * The markup is the final state; GSAP only sets start states after mount and only when motion is
 * allowed, so no-JS and reduced-motion readers see everything. Reverted on unmount (useGSAP).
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
            ease: "expo.out",
            stagger: 0.06,
            scrollTrigger: { trigger: heading, start: "top 85%", once: true },
          });
        });
        root.querySelectorAll<HTMLElement>(".reveal-fade").forEach((el) => {
          gsap.from(el, {
            y: 24,
            autoAlpha: 0,
            duration: 0.9,
            delay: 0.25,
            ease: "expo.out",
            scrollTrigger: { trigger: el, start: "top 90%", once: true },
          });
        });
      });
    },
    { scope },
  );
}

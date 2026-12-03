"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { prefersReducedMotion, useReducedMotion } from "../useReducedMotion";

let registered = false;
/** Registers GSAP plugins once. Safe to call from any client component. */
export function registerGsap(): void {
  if (registered || typeof window === "undefined") return;
  gsap.registerPlugin(ScrollTrigger, useGSAP);
  registered = true;
}
registerGsap();

const LenisContext = createContext<Lenis | null>(null);
/** The live Lenis instance, or null under reduced motion / before mount. */
export function useLenis(): Lenis | null {
  return useContext(LenisContext);
}

// Module-level handle so scrollToId works from plain event handlers.
let active: Lenis | null = null;

/**
 * Scrolls to the element with this id: Lenis when it is running, native scrollIntoView otherwise
 * (instant under reduced motion). With `focus`, moves keyboard focus there too (skip links).
 */
export function scrollToId(id: string, opts: { focus?: boolean } = {}): void {
  const el = document.getElementById(id);
  if (!el) return;
  if (active) active.scrollTo(el);
  else el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  if (opts.focus) {
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
}

/** Lenis smooth scroll driven by GSAP's ticker and wired to ScrollTrigger. Off under reduced motion. */
export function SmoothScroll({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const [lenis, setLenis] = useState<Lenis | null>(null);

  useEffect(() => {
    registerGsap();
    if (reduced) return;
    const instance = new Lenis({ autoRaf: false, anchors: false, lerp: 0.1 });
    const offScroll = instance.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => instance.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    active = instance;
    setLenis(instance);
    ScrollTrigger.refresh();
    return () => {
      offScroll();
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      instance.destroy();
      if (active === instance) active = null;
      setLenis(null);
    };
  }, [reduced]);

  useEffect(() => {
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) ScrollTrigger.refresh();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return <LenisContext.Provider value={lenis}>{children}</LenisContext.Provider>;
}

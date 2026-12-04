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

/** Height of the fixed site header; section targets land just below it. */
const HEADER_OFFSET = 64;

/** Expo-out: fast departure, long settle. Matches the entrance curve. */
const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Glide time in seconds: 1.2 s for a short hop, up to 1.6 s for four or more screens. */
function glideDuration(distance: number): number {
  const screens = distance / Math.max(1, window.innerHeight);
  return 1.2 + 0.4 * Math.min(1, screens / 4);
}

/**
 * Scrolls to the element with this id: Lenis when it is running, native scrollIntoView otherwise
 * (instant under reduced motion). Updates the URL hash without a jump. With `focus`, moves
 * keyboard focus there too (skip links).
 */
export function scrollToId(id: string, opts: { focus?: boolean } = {}): void {
  const el = document.getElementById(id);
  if (!el) return;
  if (active) {
    const isTop = id === "top";
    const offset = isTop ? 0 : -HEADER_OFFSET;
    const distance = isTop ? window.scrollY : Math.abs(el.getBoundingClientRect().top + offset);
    active.scrollTo(isTop ? 0 : el, { offset, duration: glideDuration(distance), easing: easeOutExpo });
  } else el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  const url = id === "top" ? `${window.location.pathname}${window.location.search}` : `#${id}`;
  window.history.replaceState(window.history.state, "", url);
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
    // Touch stays native (syncTouch off) so phones keep their own momentum scrolling.
    const instance = new Lenis({
      autoRaf: false,
      anchors: false,
      lerp: 0.085,
      smoothWheel: true,
      wheelMultiplier: 1,
      syncTouch: false,
    });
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

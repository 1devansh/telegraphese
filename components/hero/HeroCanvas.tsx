"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../useReducedMotion";

/**
 * Start fetching the 3D chunk as soon as this module runs in the browser, instead of waiting
 * for hydration, the WebGL probe and effects. Skipped under reduced motion (no 3D there).
 */
const scenePreload =
  typeof window !== "undefined" && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? import("./HeroScene")
    : null;
// A failed preload is retried by the loader below; don't report it as unhandled here.
scenePreload?.catch(() => {});

const HeroScene = dynamic(() => scenePreload ?? import("./HeroScene"), { ssr: false });

/** True when the browser can create a WebGL context. The probe context is released at once. */
function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Fraction of the hero scrolled above the viewport at which the scene stops rendering. */
const PAUSE_SCROLLED_OUT = 0.85;
/** Longest wait for an idle slot before the scene mounts anyway. */
const IDLE_TIMEOUT_MS = 900;

/**
 * Runs `fn` after the next paint, in an idle slot, so mounting the scene doesn't hold up the
 * page's first frames (the CSS hero intro plays then). Returns a cancel function.
 */
function afterPaintWhenIdle(fn: () => void): () => void {
  let idle = 0;
  let timer = 0;
  const raf = requestAnimationFrame(() => {
    if (typeof window.requestIdleCallback === "function") {
      idle = window.requestIdleCallback(fn, { timeout: IDLE_TIMEOUT_MS });
    } else {
      timer = window.setTimeout(fn, 200);
    }
  });
  return () => {
    cancelAnimationFrame(raf);
    if (idle) window.cancelIdleCallback(idle);
    if (timer) window.clearTimeout(timer);
  };
}

/**
 * Decorative 3D layer behind the hero text. Renders nothing (so the CSS poster shows) on the
 * server, with reduced motion, without WebGL, or after the WebGL context is lost.
 */
export function HeroCanvas() {
  const reduced = useReducedMotion(); // true during the server render
  const [supported, setSupported] = useState<boolean | null>(null);
  const [lost, setLost] = useState(false);
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null);
  const dimmer = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [scrolledAway, setScrolledAway] = useState(false);

  const disabled = reduced || lost || supported === false;
  const enabled = !disabled && supported === true;

  // The WebGL probe and the scene mount wait for an idle slot after first paint.
  useEffect(() => {
    if (reduced || supported !== null) return;
    return afterPaintWhenIdle(() => setSupported(hasWebGL()));
  }, [reduced, supported]);

  // Pause when the hero leaves the viewport or the tab is hidden.
  useEffect(() => {
    if (!wrapper || !enabled) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? true), { threshold: 0 });
    io.observe(wrapper);
    const vis = () => setTabVisible(document.visibilityState === "visible");
    vis();
    document.addEventListener("visibilitychange", vis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, [wrapper, enabled]);

  // Dim as the page scrolls past the hero (DOM only), and pause once it is mostly scrolled out;
  // that state flips rarely, so React re-renders only at the threshold.
  useEffect(() => {
    if (!enabled) return;
    const update = () => {
      if (wrapper) {
        const rect = wrapper.getBoundingClientRect();
        setScrolledAway(-rect.top / Math.max(1, rect.height) >= PAUSE_SCROLLED_OUT);
      }
      const el = dimmer.current;
      if (!el) return;
      const p = Math.min(1, Math.max(0, window.scrollY / Math.max(1, window.innerHeight)));
      el.style.opacity = String(1 - 0.65 * p);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [enabled, ready, wrapper]);

  const onFirstFrame = useCallback(() => setReady(true), []);
  const onContextLost = useCallback(() => {
    setLost(true);
    setReady(false);
  }, []);

  if (disabled) return null;

  // The hero text sits above the canvas, so the whole hero section is the pointer event source.
  const source = wrapper ? ((wrapper.closest("section") as HTMLElement | null) ?? wrapper) : null;

  return (
    <div
      ref={setWrapper}
      aria-hidden="true"
      className="absolute inset-0"
      style={{ opacity: ready ? 1 : 0, transition: "opacity 0.6s ease" }}
    >
      {enabled && source ? (
        <div ref={dimmer} className="absolute inset-0">
          <HeroScene
            frameloop={inView && tabVisible && !scrolledAway ? "always" : "never"}
            eventSource={source}
            onFirstFrame={onFirstFrame}
            onContextLost={onContextLost}
          />
        </div>
      ) : null}
    </div>
  );
}

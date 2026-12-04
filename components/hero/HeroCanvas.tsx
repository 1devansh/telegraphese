"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../useReducedMotion";
import { likelyWeakGpu } from "./useQualityTier";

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

type Probe = { ok: boolean; weakGpu: boolean };

/**
 * Whether the browser can create a WebGL context, and whether its GPU is likely too weak for
 * the top quality tier. The probe context is released at once.
 */
function probeWebGL(): Probe {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return { ok: false, weakGpu: false };
    let renderer = "";
    try {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    } catch {
      // Renderer name unavailable: judge by core count alone.
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return { ok: true, weakGpu: likelyWeakGpu(renderer, navigator.hardwareConcurrency) };
  } catch {
    return { ok: false, weakGpu: false };
  }
}

/** Fraction of the hero scrolled above the viewport at which the scene stops rendering. */
const PAUSE_SCROLLED_OUT = 0.85;

/**
 * Decorative 3D layer behind the hero text. Renders nothing (so the CSS poster shows) on the
 * server, with reduced motion, without WebGL, or after the WebGL context is lost.
 */
export function HeroCanvas() {
  const reduced = useReducedMotion(); // true during the server render
  const [supported, setSupported] = useState<boolean | null>(null);
  const [weakGpu, setWeakGpu] = useState(false);
  const [lost, setLost] = useState(false);
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null);
  const dimmer = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [scrolledAway, setScrolledAway] = useState(false);

  const disabled = reduced || lost || supported === false;
  const enabled = !disabled && supported === true;

  // Probe and mount one frame after the first paint. The hero text intro runs on the
  // compositor (transform and opacity), so the busy main thread that follows doesn't stall it.
  useEffect(() => {
    if (reduced || supported !== null) return;
    const raf = requestAnimationFrame(() => {
      const probe = probeWebGL();
      setWeakGpu(probe.weakGpu);
      setSupported(probe.ok);
    });
    return () => cancelAnimationFrame(raf);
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

  const onReady = useCallback(() => setReady(true), []);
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
            weakGpu={weakGpu}
            onReady={onReady}
            onContextLost={onContextLost}
          />
        </div>
      ) : null}
    </div>
  );
}

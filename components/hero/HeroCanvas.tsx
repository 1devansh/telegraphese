"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../useReducedMotion";

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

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

  const disabled = reduced || lost || supported === false;
  const enabled = !disabled && supported === true;

  useEffect(() => {
    if (!reduced && supported === null) setSupported(hasWebGL());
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

  // Dim as the page scrolls past the hero, and a little on narrow screens. DOM only, no re-render.
  useEffect(() => {
    if (!enabled) return;
    const update = () => {
      const el = dimmer.current;
      if (!el) return;
      const p = Math.min(1, Math.max(0, window.scrollY / Math.max(1, window.innerHeight)));
      const base = window.innerWidth < 768 ? 0.6 : 1;
      el.style.opacity = String(base * (1 - 0.65 * p));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [enabled, ready]);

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
      style={{ opacity: ready ? 1 : 0, transition: "opacity 1.2s ease" }}
    >
      {enabled && source ? (
        <div ref={dimmer} className="absolute inset-0">
          <HeroScene
            frameloop={inView && tabVisible ? "always" : "never"}
            eventSource={source}
            onFirstFrame={onFirstFrame}
            onContextLost={onContextLost}
          />
        </div>
      ) : null}
    </div>
  );
}

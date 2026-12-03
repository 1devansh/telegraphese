"use client";

import { useEffect, useRef } from "react";
import { useReducedMotion } from "../useReducedMotion";

/**
 * A damped pointer tilt (max `maxDeg`, perspective 1200px) for a paper form on the desk.
 * Off for coarse pointers and under reduced motion.
 */
export function useTilt<T extends HTMLElement>(maxDeg = 1.5) {
  const ref = useRef<T>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;

    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;
    let raf = 0;

    const loop = () => {
      x += (targetX - x) * 0.1;
      y += (targetY - y) * 0.1;
      el.style.transform = `perspective(1200px) rotateX(${y.toFixed(3)}deg) rotateY(${x.toFixed(3)}deg)`;
      if (Math.abs(targetX - x) > 0.002 || Math.abs(targetY - y) > 0.002) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
        if (targetX === 0 && targetY === 0) el.style.transform = "";
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      targetX = Math.max(-1, Math.min(1, px * 2)) * maxDeg;
      targetY = -Math.max(-1, Math.min(1, py * 2)) * maxDeg;
      kick();
    };
    const leave = () => {
      targetX = 0;
      targetY = 0;
      kick();
    };

    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(raf);
      el.style.transform = "";
    };
  }, [reduced, maxDeg]);

  return ref;
}

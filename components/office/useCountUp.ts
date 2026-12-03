"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "../useReducedMotion";

const expoOut = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/**
 * Counts from 0 up to `target` with an expo-out curve. Under reduced motion it returns the
 * final value immediately and reports `done` straight away. Purely visual: callers keep the
 * real number in the DOM for screen readers.
 */
export function useCountUp(target: number, duration = 1400): { value: number; done: boolean } {
  const reduced = useReducedMotion();
  const [anim, setAnim] = useState<{ target: number; value: number; done: boolean }>({ target, value: 0, done: false });

  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    let start = 0;
    const frame = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / duration);
      const done = t >= 1;
      setAnim({ target, value: done ? target : target * expoOut(t), done });
      if (!done) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, reduced]);

  if (reduced) return { value: target, done: true };
  // A new target restarts from zero until the first frame of the new animation lands.
  if (anim.target !== target) return { value: 0, done: false };
  return { value: anim.value, done: anim.done };
}

"use client";

import type { PerformanceMonitorProps } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Render quality, stepped by measured frame rate.
 * 2: full look. 1: shadows refresh only when something moves, cheaper bloom, no grain.
 * 0: no post-processing, fewer motes, scene capped at TIER0_FPS so page scrolling keeps its rate.
 */
export type QualityTier = 0 | 1 | 2;

/** Frame-rate cap for the scene at tier 0. */
export const TIER0_FPS = 30;

const MAX_DPR = 1.5;
const MIN_DPR = 0.6;
const DESKTOP_BUDGET = 1.6e6;
const NARROW_BUDGET = 0.7e6;
const TIER_BUDGET: Record<QualityTier, number> = { 0: 0.55, 1: 0.75, 2: 1 };

/**
 * Pixel ratio that keeps the canvas under a rendered-pixel budget, so a large window doesn't
 * cost more than a small one. Rounded to 2 decimals so tiny resizes don't re-render.
 */
export function budgetDpr(cssWidth: number, cssHeight: number, narrow: boolean, tier: QualityTier): number {
  const device = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const budget = (narrow ? NARROW_BUDGET : DESKTOP_BUDGET) * TIER_BUDGET[tier];
  const area = Math.max(1, cssWidth * cssHeight);
  const dpr = Math.max(MIN_DPR, Math.min(device, narrow ? 1 : MAX_DPR, Math.sqrt(budget / area)));
  return Math.round(dpr * 100) / 100;
}

/** Renderer names of GPUs that rarely hold the full look at a large window size. */
const WEAK_GPU = /intel|uhd|iris|swiftshader|llvmpipe/i;

/**
 * True when the device is unlikely to hold tier 2, judged from the WebGL renderer string and
 * the CPU core count. Starting such a device one tier down saves the shader recompile that a
 * tier drop costs a few seconds after the reveal.
 */
export function likelyWeakGpu(renderer: string, cores: number | undefined): boolean {
  return WEAK_GPU.test(renderer) || (cores ?? 8) <= 8;
}

/**
 * Quality tier driven by drei's PerformanceMonitor. Returns the tier (React state, changes
 * rarely) and the props to spread on <PerformanceMonitor>. Bounds depend on the tier, so the
 * top tier never "inclines" and the bottom tier never "declines": only real steps count as flips.
 * Narrow screens and weak GPUs start at tier 1 and step up only if they hold the frame rate.
 */
export function useQualityTier(
  narrow: boolean,
  weakGpu = false,
): { tier: QualityTier; monitor: PerformanceMonitorProps } {
  const [tier, setTier] = useState<QualityTier>(narrow || weakGpu ? 1 : 2);
  const tierRef = useRef<QualityTier>(tier);
  /**
   * Highest tier still allowed. A tier that has declined once is not re-entered, so a device
   * that sits near a bound settles instead of flipping (each flip rebuilds the effect chain,
   * resizes the canvas and re-renders the scene, which is itself the jank it reacts to).
   */
  const ceiling = useRef<QualityTier>(2);
  useEffect(() => {
    tierRef.current = tier;
  }, [tier]);

  const monitor = useMemo<PerformanceMonitorProps>(
    () => ({
      flipflops: 3,
      bounds: (refreshrate: number): [number, number] => {
        const t = tierRef.current;
        // Throttled to TIER0_FPS: step up only when it holds the cap.
        if (t === 0) return [0, ceiling.current > 0 ? TIER0_FPS - 3 : Number.POSITIVE_INFINITY];
        const [lower, upper] = refreshrate > 100 ? [60, 100] : [50, 58];
        return [lower, t >= ceiling.current ? Number.POSITIVE_INFINITY : upper];
      },
      onDecline: () => {
        const t = tierRef.current;
        if (t === 0) return;
        const next = (t - 1) as QualityTier;
        ceiling.current = next;
        tierRef.current = next;
        setTier(next);
      },
      onIncline: () => {
        const t = tierRef.current;
        if (t >= ceiling.current) return;
        const next = (t + 1) as QualityTier;
        tierRef.current = next;
        setTier(next);
      },
      onFallback: () => {
        ceiling.current = 0;
        tierRef.current = 0;
        setTier(0);
      },
    }),
    [],
  );

  return { tier, monitor };
}

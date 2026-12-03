"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useState, type RefObject } from "react";
import { keySteps, type KeyStep } from "@/lib/client/morse";
import { currentStage, onWire, type WireStage } from "@/lib/client/wireBus";

/** Seconds on the performance clock; shared by every part of the scene. */
export function wireNow(): number {
  return performance.now() / 1000;
}

/** Mutable signal state read by the scene each frame. Written by wire events, never by React state. */
export type WireSignals = {
  stage: WireStage;
  working: boolean;
  keyDown: boolean;
  /** wireNow() of the last key change. */
  keyChangedAt: number;
  /** Pulses waiting to be launched by the wire. */
  pending: number;
  /** Insulator glow, eased 0..1 towards 1 while the pipeline works. */
  glow: number;
  /** Lamp flare 0..1, decays after "done". */
  flare: number;
  /** Lamp dips and stutters until this time after "error". */
  stutterUntil: number;
  /** Taps "HI" on the key (user click). */
  tapHi: () => void;
};

const MAX_PENDING = 48;
const WORKING: ReadonlySet<WireStage> = new Set<WireStage>(["split", "compress", "readBack", "audit", "restore"]);

const STOP_STEPS: readonly KeyStep[] = keySteps("STOP");
const HI_STEPS: readonly KeyStep[] = keySteps("HI");
const WORK_STEPS: readonly KeyStep[] = [...keySteps("TELEGRAPHESE"), { down: false, units: 7 }];

type SeqKind = "idle" | "work" | "hi";

/**
 * Subscribes to the wire bus and drives the key's Morse sequencer and pulse timers.
 * Everything lands in one mutable object, so wire events never re-render React.
 * Must be called inside the R3F <Canvas> tree (uses useFrame).
 */
export function useWireSignals(clickRef: RefObject<(() => void) | null>): WireSignals {
  const [engine] = useState(() => {
    let seq: readonly KeyStep[] | null = null;
    let seqKind: SeqKind = "idle";
    let idx = 0;
    let unit = 0.09;
    let stepEndsAt = 0;
    const start = wireNow();
    let nextPulseAt = start + 0.6;
    let nextIdleTapAt = start + 3;

    const signals: WireSignals = {
      stage: "idle",
      working: false,
      keyDown: false,
      keyChangedAt: 0,
      pending: 0,
      glow: 0,
      flare: 0,
      stutterUntil: 0,
      tapHi: () => begin(HI_STEPS, 0.08, "hi", wireNow()),
    };

    function setKey(down: boolean, t: number) {
      if (signals.keyDown === down) return;
      signals.keyDown = down;
      signals.keyChangedAt = t;
      if (down) clickRef.current?.();
    }

    function begin(steps: readonly KeyStep[], unitSec: number, kind: SeqKind, t: number) {
      seq = steps;
      seqKind = kind;
      unit = unitSec;
      idx = 0;
      const first = steps[0];
      if (!first) {
        seq = null;
        return;
      }
      setKey(first.down, t);
      stepEndsAt = t + first.units * unit;
    }

    function end(t: number) {
      seq = null;
      setKey(false, t);
    }

    function setStage(stage: WireStage, t: number) {
      const wasWorking = signals.working;
      signals.stage = stage;
      signals.working = WORKING.has(stage);
      if (signals.working && !wasWorking) nextPulseAt = t;
      if (!signals.working && seqKind === "work" && seq) end(t);
      if (stage === "done") {
        signals.pending = Math.min(MAX_PENDING, signals.pending + 12);
        signals.flare = 1;
      } else if (stage === "error") {
        signals.stutterUntil = t + 1;
      }
    }

    function frame(delta: number) {
      const t = wireNow();
      const dt = Math.min(delta, 0.1);

      // Pulses: ambient when idle, frequent while working.
      if (t >= nextPulseAt) {
        signals.pending = Math.min(MAX_PENDING, signals.pending + 1);
        nextPulseAt = t + (signals.working ? 0.35 : 2.2);
      }

      // Key sequencer.
      if (seq) {
        if (t > stepEndsAt + 0.5) {
          end(t); // resumed after a pause: drop the stale sequence
        } else if (t >= stepEndsAt) {
          idx++;
          const step = seq[idx];
          if (!step) end(t);
          else {
            setKey(step.down, t);
            stepEndsAt = t + step.units * unit;
          }
        }
      }
      if (!seq) {
        if (signals.working) begin(WORK_STEPS, 0.06, "work", t);
        else if (t >= nextIdleTapAt) {
          begin(STOP_STEPS, 0.09, "idle", t);
          nextIdleTapAt = t + 9;
        }
      }

      signals.glow += ((signals.working ? 1 : 0) - signals.glow) * Math.min(1, dt * 3);
      signals.flare *= Math.exp(-dt * 2.2);
    }

    return { signals, setStage, frame };
  });

  useEffect(() => {
    engine.setStage(currentStage(), wireNow());
    return onWire((e) => {
      if (e.type === "pulse") engine.signals.pending = Math.min(MAX_PENDING, engine.signals.pending + 1);
      else engine.setStage(e.stage, wireNow());
    });
  }, [engine]);

  useFrame((_, delta) => engine.frame(delta));

  return engine.signals;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Lever angle for a key-like part. Down: fast ease-out to `downAngle` over `downDur`.
 * Up: springy return (ease-out-back, slight overshoot) over `upDur`.
 */
export function leverAngle(down: boolean, since: number, from: number, downAngle: number, downDur: number, upDur: number): number {
  if (down) {
    const k = clamp01(since / downDur);
    return from + (downAngle - from) * (1 - (1 - k) ** 3);
  }
  const k = clamp01(since / upDur) - 1;
  const c = 2.2;
  const e = 1 + (c + 1) * k ** 3 + c * k ** 2;
  return from * (1 - e);
}

/**
 * A tiny browser-safe event bus for the "wire": the office emits pipeline stages and a pulse
 * per printed word; decorative scenes (hero, rail) subscribe. No React, no DOM.
 */

export type WireStage = "idle" | "split" | "compress" | "readBack" | "audit" | "restore" | "done" | "error";
export type WireEvent = { type: "stage"; stage: WireStage } | { type: "pulse" };

const listeners = new Set<(e: WireEvent) => void>();
let stage: WireStage = "idle";

/** Broadcasts an event. "stage" events also update currentStage(). */
export function emitWire(e: WireEvent): void {
  if (e.type === "stage") stage = e.stage;
  for (const fn of [...listeners]) fn(e);
}

/** Subscribes to wire events; returns an unsubscribe function. */
export function onWire(fn: (e: WireEvent) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function currentStage(): WireStage {
  return stage;
}

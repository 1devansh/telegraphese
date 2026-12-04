/**
 * A tiny browser-safe event bus for the hand-played telegraph key. The 3D key and the
 * keyboard practise button emit presses; the hero scene and the received tape subscribe.
 * It also carries the key's on-screen position (anchors) from the scene to the DOM hint and
 * tape, written straight to their styles. No React, so neither ever re-renders the canvas.
 */

/** `t` is performance.now() in milliseconds. "sos" is emitted once the tape decodes SOS. */
export type KeyEvent = { type: "down" | "up" | "sos"; t: number };

const listeners = new Set<(e: KeyEvent) => void>();

/** Broadcasts a key event to every subscriber. */
export function emitKey(e: KeyEvent): void {
  for (const fn of [...listeners]) fn(e);
}

/** Subscribes to key events; returns an unsubscribe function. */
export function onKey(fn: (e: KeyEvent) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** "knob": top of the key's knob (the hint). "base": front of the key's base (the tape). */
export type AnchorName = "knob" | "base";

/** The parts of an element an anchor writes to (an HTMLElement fits). */
export type AnchorTarget = { style: { transform: string }; dataset: Record<string, string | undefined> };

type Anchor = { x: number; y: number; visible: boolean; targets: Set<AnchorTarget> };

const anchors: Record<AnchorName, Anchor> = {
  knob: { x: 0, y: 0, visible: false, targets: new Set() },
  base: { x: 0, y: 0, visible: false, targets: new Set() },
};

function apply(el: AnchorTarget, a: Anchor): void {
  const state = a.visible ? "true" : "false";
  if (el.dataset.anchored !== state) el.dataset.anchored = state;
  const transform = a.visible ? `translate3d(${a.x.toFixed(1)}px, ${a.y.toFixed(1)}px, 0)` : "";
  if (el.style.transform !== transform) el.style.transform = transform;
}

/**
 * Publishes an anchor's position in CSS px from the hero section's top-left. Bound elements get
 * `transform: translate3d(x, y, 0)` and `data-anchored="true"`; when not visible the transform
 * is cleared and `data-anchored="false"`.
 */
export function setAnchor(name: AnchorName, x: number, y: number, visible: boolean): void {
  const a = anchors[name];
  a.x = x;
  a.y = y;
  a.visible = visible;
  for (const el of a.targets) apply(el, a);
}

/** Binds an element to an anchor (applying its current state now); returns an unbind function. */
export function bindAnchor(name: AnchorName, el: AnchorTarget): () => void {
  const a = anchors[name];
  a.targets.add(el);
  apply(el, a);
  return () => {
    a.targets.delete(el);
  };
}
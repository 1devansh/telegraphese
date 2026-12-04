"use client";

import { useEffect, useRef, useState } from "react";
import { bindAnchor, emitKey, onKey } from "@/lib/client/keyBus";
import { DASH_MS, LETTER_GAP_MS, readKeying, WORD_GAP_MS, type KeyPress } from "@/lib/client/morse";

/** Characters of decoded text kept on the tape. */
const KEEP = 24;
/** The tape fades this long after the last release. */
const FADE_AFTER_MS = 8000;
/** Matches the CSS fade, after which the session is cleared. */
const FADE_MS = 600;
/** Upper bound on a session's stored presses. */
const MAX_PRESSES = 600;
const SOS_REPLY = "\u2014 RECEIVED, HELP IS ON THE WAY";
const BOO_REPLY = "\u2014 BOO TO YOU TOO";

const DOT = "\u00b7";
const DASH = "\u2013";

type Session = {
  presses: KeyPress[];
  /** performance.now() of the current key down, or null when the key is up. */
  held: number | null;
  active: boolean;
  sos: boolean;
  boo: boolean;
};

const EMPTY: Session = { presses: [], held: null, active: false, sos: false, boo: false };

const glyphs = (code: string) => [...code].map((c) => (c === "-" ? DASH : DOT)).join("");

/**
 * A paper ticker tape that prints what the visitor keys on the hero's telegraph key: the live
 * dots and dashes of the current letter, then each decoded letter. Listens to the key bus.
 * On wide screens it hangs below the 3D key (the scene publishes the "base" anchor); without
 * the scene, and on phones, it sits in a fixed spot (see .received-pos in globals.css).
 */
export function ReceivedTape() {
  const [session, setSession] = useState<Session>(EMPTY);
  const pos = useRef<HTMLDivElement>(null);
  useEffect(() => (pos.current ? bindAnchor("base", pos.current) : undefined), []);
  const [now, setNow] = useState(0);
  const sosLetters = useRef(0);
  const booLetters = useRef(0);

  useEffect(() => {
    let ticks: number[] = [];
    let fade = 0;
    const tickAt = (delays: number[]) => {
      for (const id of ticks) window.clearTimeout(id);
      ticks = delays.map((ms) => window.setTimeout(() => setNow(performance.now()), ms));
    };
    const off = onKey((e) => {
      if (e.type === "sos") return;
      window.clearTimeout(fade);
      if (e.type === "down") {
        setSession((s) => (s.held !== null ? s : { ...s, held: e.t, active: true }));
        tickAt([DASH_MS + 1]);
      } else {
        setSession((s) => {
          if (s.held === null) return s;
          const presses = [...s.presses, { down: s.held, up: e.t }];
          return { ...s, held: null, presses: presses.length > MAX_PRESSES ? presses.slice(-MAX_PRESSES) : presses };
        });
        tickAt([LETTER_GAP_MS + 1, WORD_GAP_MS + 1]);
        fade = window.setTimeout(() => setSession((s) => (s.held === null ? { ...s, active: false } : s)), FADE_AFTER_MS);
      }
      setNow(e.t);
    });
    return () => {
      off();
      for (const id of ticks) window.clearTimeout(id);
      window.clearTimeout(fade);
    };
  }, []);

  // Once faded out, clear the session so the next visit starts a fresh tape.
  useEffect(() => {
    if (session.active || session.presses.length === 0) return;
    const id = window.setTimeout(() => {
      sosLetters.current = 0;
      booLetters.current = 0;
      setSession((s) => (s.active ? s : EMPTY));
    }, FADE_MS);
    return () => window.clearTimeout(id);
  }, [session.active, session.presses.length]);

  const { text, pending } = readKeying(session.presses, session.held !== null ? -Infinity : now);
  const letters = text.replace(/ /g, "");

  // SOS anywhere in the stream: reply on the tape and flare the lamp, once per new SOS.
  useEffect(() => {
    const count = letters.split("SOS").length - 1;
    if (count > sosLetters.current) {
      sosLetters.current = count;
      setSession((s) => ({ ...s, sos: true }));
      emitKey({ type: "sos", t: performance.now() });
    }
  }, [letters]);

  // BOO: a reply on the tape (the scene spots the same keying and makes the gas lamp gutter).
  useEffect(() => {
    const count = letters.split("BOO").length - 1;
    if (count > booLetters.current) {
      booLetters.current = count;
      setSession((s) => ({ ...s, boo: true }));
    }
  }, [letters]);

  const last = session.presses.at(-1);
  const held = session.held;
  let live = glyphs(pending);
  if (held !== null) live += now - held >= DASH_MS ? DASH : DOT;
  const wordEnded = held === null && !pending && last !== undefined && now - last.up > WORD_GAP_MS;

  const decoded = text
    .split(" ")
    .filter(Boolean)
    .map((w) => [...w].join(" "))
    .join(" / ");
  const tail = live ? ` ${live}` : wordEnded && decoded ? " /" : "";
  const room = Math.max(0, KEEP - tail.length);
  const shown = (decoded.length > room ? decoded.slice(-room) : decoded) + tail;

  // Whole letters only, each its own node, so screen readers announce them one by one.
  const spoken = [...letters].map((ch, i) => ({ i, ch })).slice(-KEEP);

  return (
    <>
      <div ref={pos} aria-hidden="true" data-anchored="false" className="received-pos pointer-events-none">
        <div data-state={session.active ? "on" : "off"} className="received-tape">
        <div className="tape flex items-center gap-2 overflow-hidden whitespace-nowrap py-1.5 pr-3 font-type text-[0.95rem] leading-tight">
          <span className="shrink-0 text-ink-soft">RECEIVED {DOT}</span>
          <span className="flex min-w-0 flex-1 justify-end overflow-hidden">
            <span className="whitespace-pre">{shown}</span>
            <span className="received-caret">_</span>
          </span>
        </div>
        {session.sos ? <p className="tape mt-1 py-1 pr-3 font-type text-[0.9rem] leading-tight">{SOS_REPLY}</p> : null}
        {session.boo ? <p className="tape mt-1 py-1 pr-3 font-type text-[0.9rem] leading-tight">{BOO_REPLY}</p> : null}
        </div>
      </div>
      <div aria-live="polite" aria-relevant="additions" className="sr-only">
        {spoken.map(({ i, ch }) => (
          <span key={i}>{ch === "?" ? "unknown letter" : ch} </span>
        ))}
        {session.sos ? <span>Received, help is on the way.</span> : null}
        {session.boo ? <span>Boo to you too.</span> : null}
      </div>
    </>
  );
}

/**
 * "Tap the key": a brass tag and a soft ring on the 3D key's knob. The scene publishes the
 * "knob" anchor once it has been on screen a moment; without the scene it never shows.
 * Retires for good after the first press (pointer or keyboard).
 */
export function KeyHint() {
  const el = useRef<HTMLDivElement>(null);
  const [retired, setRetired] = useState(false);

  useEffect(() => {
    if (retired || !el.current) return;
    const unbind = bindAnchor("knob", el.current);
    const off = onKey((e) => {
      if (e.type === "down") setRetired(true);
    });
    return () => {
      unbind();
      off();
    };
  }, [retired]);

  return (
    <div ref={el} aria-hidden="true" data-anchored="false" data-retired={retired ? "true" : "false"} className="key-hint">
      <span className="key-hint-ring" />
      <span className="key-hint-tag">Tap the key</span>
    </div>
  );
}
"use client";

import { useEffect, useRef } from "react";
import type { progressOf } from "@/lib/client/officeReducer";
import { onWire } from "@/lib/client/wireBus";
import { prefersReducedMotion } from "../useReducedMotion";

type Progress = ReturnType<typeof progressOf>;
type StationState = "pending" | "active" | "complete" | "fault";

const STATIONS = [
  { stage: "split", name: "File", hint: "split into segments" },
  { stage: "compress", name: "Compress", hint: "rewrite in telegraphese" },
  { stage: "readBack", name: "Read back", hint: "decoded blind" },
  { stage: "audit", name: "Audit", hint: "SAFE \u00b7 RISKY \u00b7 LOST" },
  { stage: "restore", name: "Restore", hint: "originals put back" },
] as const;

const SPOKEN: Record<StationState, string> = { pending: "pending", active: "working", complete: "done", fault: "fault" };

const SKIPPED_HINT = "skipped (rule check instead)";
const MODEL_HINT = "keep/drop model";

function statesFor(progress: Progress, faultAt: number, skip: number): StationState[] {
  if (progress === "idle") return STATIONS.map(() => "pending");
  if (progress === "done") return STATIONS.map((_, i) => (i === skip ? "pending" : "complete"));
  if (progress === "error") return STATIONS.map((_, i) => (i < faultAt ? "complete" : i === faultAt ? "fault" : "pending"));
  const reached = STATIONS.findIndex((s) => s.stage === progress);
  // The next working station, stepping over a skipped one.
  const next = reached + 1 === skip ? reached + 2 : reached + 1;
  return STATIONS.map((_, i) => (i === skip ? "pending" : i <= reached ? "complete" : i === next ? "active" : "pending"));
}

type Props = {
  progress: Progress;
  /** On error: index of the station that was working when the line faulted. */
  faultAt?: number;
  /** True when the run has no read-back stage (rules mode): that station is shown as skipped. */
  skipReadBack?: boolean;
  /** True when the trained keep/drop model is (or was) the compressor for this run. */
  modelRun?: boolean;
};

/** The pipeline as a wire between five brass terminals; the working station glows. */
export function PipelineRail({ progress, faultAt = 0, skipReadBack = false, modelRun = false }: Props) {
  const skip = skipReadBack ? STATIONS.findIndex((s) => s.stage === "readBack") : -1;
  const states = statesFor(progress, faultAt, skip);
  const activeRef = useRef<HTMLSpanElement | null>(null);

  // One brief flash of the working terminal per word printed on the tape.
  useEffect(
    () =>
      onWire((e) => {
        const el = activeRef.current;
        if (e.type !== "pulse" || !el || prefersReducedMotion()) return;
        el.classList.remove("is-flash");
        void el.offsetWidth; // restart the animation
        el.classList.add("is-flash");
      }),
    [],
  );

  return (
    <ol aria-label="Pipeline" className="rail">
      {STATIONS.map((s, i) => {
        const state = states[i];
        const skipped = i === skip;
        // Current flows past a skipped station, so its wire takes the state of the station after it.
        const next = i + 1 === skip ? states[i + 2] : states[i + 1];
        return (
          <li
            key={s.stage}
            className="rail-station"
            data-state={state}
            data-skipped={skipped || undefined}
            aria-current={state === "active" ? "step" : undefined}
          >
            {next && <span aria-hidden="true" className="rail-wire" data-state={next === "active" ? "live" : next} />}
            <span aria-hidden="true" className="rail-terminal" ref={state === "active" ? activeRef : undefined}>
              <span className="rail-screw" />
              <span className="rail-halo" />
              {state === "complete" && (
                <svg viewBox="0 0 12 12" className="rail-check">
                  <path d="M2.5 6.2 5 8.6 9.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </span>
            <span className="rail-text">
              <span className="rail-name">
                {s.name}
                <span className="sr-only">, {skipped ? "skipped" : SPOKEN[state]}</span>
              </span>
              <span className="rail-hint">{skipped ? SKIPPED_HINT : modelRun && s.stage === "compress" ? MODEL_HINT : s.hint}</span>
              {state === "fault" && (
                <span aria-hidden="true" className="rail-fault">
                  fault
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

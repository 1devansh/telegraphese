// Client state for the telegraph office (design §7.2). Pure; live and fixture runs share it.

import type { Compressed, Decoded, Mode, PipelineEvent, PipelineResult, SplitResult, Used, Verdict } from "../types";

/** Why a recorded run is on screen. "sample": an unedited bundled sample replays its recording, saving a paid live call. */
export type FixtureReason = "sample" | "no_key" | "rate_limited" | "live_error";

export type OfficeState = {
  runId: number;
  status: "idle" | "running" | "done" | "error";
  mode: "live" | "fixture";
  /** The compressor mode a live run asked for; missing means "claude". */
  runMode?: Mode;
  fixture?: { reason: FixtureReason; detail?: string; at: string; model: string };
  split?: SplitResult;
  compressed?: Compressed[];
  decoded?: Decoded[];
  verdicts?: Verdict[];
  restored?: { used: { id: number; used: Used }[]; finalText: string };
  result?: PipelineResult;
  error?: { message: string; suggestSample: boolean };
};

export type OfficeAction =
  | { type: "startLive"; runId: number; runMode?: Mode }
  | { type: "startFixture"; runId: number; reason: FixtureReason; detail?: string; at: string; model: string }
  | { type: "event"; runId: number; event: PipelineEvent }
  | { type: "fail"; message: string; suggestSample: boolean }
  | { type: "reset" };

export const initialOffice: OfficeState = { runId: 0, status: "idle", mode: "live" };

export function officeReducer(state: OfficeState, action: OfficeAction): OfficeState {
  switch (action.type) {
    case "startLive":
      return { runId: action.runId, status: "running", mode: "live", ...(action.runMode ? { runMode: action.runMode } : {}) };
    case "startFixture":
      return {
        runId: action.runId,
        status: "running",
        mode: "fixture",
        fixture: { reason: action.reason, detail: action.detail, at: action.at, model: action.model },
      };
    case "fail":
      return { ...state, status: "error", error: { message: action.message, suggestSample: action.suggestSample } };
    case "reset":
      return { ...initialOffice, runId: state.runId };
    case "event": {
      if (action.runId !== state.runId || state.status !== "running") return state; // stale run
      const e = action.event;
      switch (e.type) {
        case "split":
          return { ...state, split: { segments: e.segments, trailing: e.trailing } };
        case "compress":
          return { ...state, compressed: e.compressed };
        case "readBack":
          return { ...state, decoded: e.decoded };
        case "audit":
          return { ...state, verdicts: e.verdicts };
        case "restore":
          return { ...state, restored: { used: e.used, finalText: e.finalText } };
        case "result":
          return { ...state, status: "done", result: e.result };
        case "error":
          return { ...state, status: "error", error: { message: e.message, suggestSample: true } };
      }
    }
  }
  return state;
}

/** True when this run has no read-back stage (free mode: rules compress, offline rule check). */
export function readBackSkipped(s: OfficeState): boolean {
  return (s.result?.mode ?? s.runMode) === "free";
}

/** Last stage reached, for the operator's status line. */
export function progressOf(s: OfficeState): "idle" | "split" | "compress" | "readBack" | "audit" | "restore" | "done" | "error" {
  if (s.status === "idle") return "idle";
  if (s.status === "error") return "error";
  if (s.result) return "done";
  if (s.restored) return "restore";
  if (s.verdicts) return "audit";
  if (s.decoded) return "readBack";
  if (s.compressed) return "compress";
  return "split";
}

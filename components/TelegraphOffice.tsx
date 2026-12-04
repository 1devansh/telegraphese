"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { initialOffice, officeReducer, progressOf, readBackSkipped, type FixtureReason, type OfficeState } from "@/lib/client/officeReducer";
import { readNdjson } from "@/lib/client/readNdjson";
import { replayEvents } from "@/lib/client/replayFixture";
import { emitWire } from "@/lib/client/wireBus";
import { join } from "@/lib/sentences";
import type { BrowserModelInfo, Mode, SampleFixture } from "@/lib/types";
import { AuditView } from "./AuditView";
import { FinalMessage } from "./FinalMessage";
import { formatInt } from "./format";
import { ModeBanner } from "./ModeBanner";
import { PipelineRail } from "./office/PipelineRail";
import { Operator } from "./Operator";
import { ReadBackSlip } from "./ReadBackSlip";
import { Receipt } from "./Receipt";
import { useSounderContext } from "./site/SounderContext";
import { SplitWords } from "./site/SplitWords";
import { TelegramBlank } from "./TelegramBlank";
import { TickerTape } from "./TickerTape";
import { prefersReducedMotion } from "./useReducedMotion";

type Props = {
  live: boolean;
  maxInputChars: number;
  samples: SampleFixture[];
  /** Server flag: offer the local compressor modes (rules, rules + Claude check). */
  localModes?: boolean;
  /** Server flag: free and verified runs compress with the trained model (rules if it fails). */
  modelCompressor?: boolean;
  /** Server flag: the trained model runs in the visitor's browser for free and verified runs. */
  browserModel?: BrowserModelInfo | null;
};

const REPLAY_GAP_MS = 650;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const NO_RESULT: Record<FixtureReason, string> = {
  sample: "This sample has no recorded run.",
  no_key: "Live wire down: this server has no API key, so only the samples can run (from recorded results).",
  rate_limited: "The office is busy: the hourly limit for live runs was reached.",
  live_error: "The live run failed.",
};

export function TelegraphOffice({ live, maxInputChars, samples, localModes = false, modelCompressor = false, browserModel = null }: Props) {
  const [state, dispatch] = useReducer(officeReducer, initialOffice);
  const firstSample = samples[0];
  const [sampleId, setSampleId] = useState(firstSample?.id ?? "");
  const [text, setText] = useState(firstSample?.text ?? "");
  const [inputError, setInputError] = useState<string>();
  const [operatorMode, setOperatorMode] = useState<Mode>("claude");
  const [modelLoad, setModelLoad] = useState<string | null>(null);
  const [browserNote, setBrowserNote] = useState<string>();
  const browser = localModes ? browserModel : null;
  const mode: Mode = localModes ? operatorMode : "claude";
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const sounder = useSounderContext();
  const sounderRef = useRef(sounder);
  useEffect(() => {
    sounderRef.current = sounder;
  }, [sounder]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // One wire pulse per printed word; the sounder clicks along only when switched on.
  // Stable identity, so toggling the sounder does not restart the tape.
  const onTick = useCallback(() => {
    emitWire({ type: "pulse" });
    if (sounderRef.current.on) sounderRef.current.click();
  }, []);

  const replay = useCallback(async (sample: SampleFixture, reason: FixtureReason, detail?: string) => {
    if (!sample.recorded) return false;
    const runId = ++runRef.current;
    dispatch({ type: "startFixture", runId, reason, detail, at: sample.recorded.at, model: sample.recorded.model });
    const gap = prefersReducedMotion() ? 0 : REPLAY_GAP_MS;
    for (const event of replayEvents(sample.recorded.result)) {
      await sleep(gap);
      if (runRef.current !== runId) return true; // superseded by a newer run
      dispatch({ type: "event", runId, event });
    }
    return true;
  }, []);

  const fallback = useCallback(
    async (sample: SampleFixture | undefined, reason: FixtureReason, detail?: string) => {
      if (sample && (await replay(sample, reason, detail))) return;
      const base = NO_RESULT[reason] + (detail ? ` ${detail}` : "");
      const message = sample
        ? `${base} This sample has no recorded run yet.`
        : `${base} Pick a sample from the list to see a recorded run.`;
      if (runRef.current === 0) runRef.current = 1;
      dispatch({ type: "fail", message, suggestSample: !sample });
    },
    [replay],
  );

  async function send() {
    setInputError(undefined);
    setBrowserNote(undefined);
    if (text.trim() === "") return setInputError("The telegram blank is empty.");
    if (text.length > maxInputChars) {
      return setInputError(`Telegram too long: the limit is ${formatInt(maxInputChars)} characters; yours is ${formatInt(text.length)}.`);
    }
    const sample = samples.find((s) => s.id === sampleId && s.text === text);
    abortRef.current?.abort();
    // Free (rules-only) runs need no API key and cost nothing, so they always run live.
    if (!live && mode !== "free") return fallback(sample, "no_key");
    // Unedited samples replay their recorded run: same result, instant, and no paid call.
    // Recordings are Claude-mode runs, so other modes run live.
    if (mode === "claude" && sample?.recorded) return void (await replay(sample, "sample"));

    const runId = ++runRef.current;
    const abort = new AbortController();
    abortRef.current = abort;
    dispatch(mode === "claude" ? { type: "startLive", runId } : { type: "startLive", runId, runMode: mode });

    // The trained model in the browser: free runs never call our API; verified runs send the compressed text.
    let compressed: Record<string, string> | undefined;
    if (browser && mode !== "claude") {
      try {
        // Lazy: transformers.js and the browser pipeline load only when this mode is used.
        const { runInBrowser } = await import("@/lib/client/browserPipeline");
        const out = await runInBrowser({
          info: browser,
          mode,
          text,
          onLoadLine: setModelLoad,
          onEvent: (event) => dispatch({ type: "event", runId, event }),
          current: () => runRef.current === runId,
        });
        if (runRef.current !== runId || !out.compressed) return;
        compressed = out.compressed;
      } catch (err) {
        if (runRef.current !== runId) return;
        console.error("[browser model]", err);
        // Start the run over on the server so no half-finished browser events remain on the desk.
        dispatch({ type: "startLive", runId, runMode: mode });
        setBrowserNote("The compression model could not run in this browser, so the server compressed this message instead.");
      }
    }

    let res: Response;
    try {
      res = await fetch("/api/telegraph", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "claude" ? { text } : compressed ? { text, mode, compressed } : { text, mode }),
        signal: abort.signal,
      });
    } catch {
      if (abort.signal.aborted) return;
      return fallback(sample, "live_error", "Could not reach the office.");
    }

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string; retryAfterSeconds?: number };
      if (res.status === 400) {
        dispatch({ type: "reset" });
        return setInputError(body.message ?? "The office could not read that telegram.");
      }
      if (res.status === 503) return fallback(sample, "no_key");
      if (res.status === 429) {
        const mins = Math.ceil((body.retryAfterSeconds ?? 3600) / 60);
        return fallback(sample, "rate_limited", `Next live run in about ${mins} min.`);
      }
      return fallback(sample, "live_error", body.message);
    }

    try {
      for await (const event of readNdjson(res)) {
        if (runRef.current !== runId) return;
        if (event.type === "error") return fallback(sample, "live_error", event.message);
        dispatch({ type: "event", runId, event });
      }
    } catch {
      if (abort.signal.aborted) return;
      return fallback(sample, "live_error", "The connection dropped mid-message.");
    }
  }

  function pickSample(id: string) {
    setSampleId(id);
    setInputError(undefined);
    const s = samples.find((x) => x.id === id);
    if (s) setText(s.text);
  }

  const progress = progressOf(state);
  const busy = state.status === "running";
  const split = state.split;
  const tapeText = split && state.compressed ? join(split.segments, split.trailing, (s) => state.compressed!.find((c) => c.id === s.id)?.compressed ?? s.text) : undefined;
  const started = state.status !== "idle" && !!split;
  const skipReadBack = readBackSkipped(state);
  // Until the receipt says which compressor ran, assume the configured one for local runs.
  const modelRun = state.result
    ? state.result.receipt.compressor === "model"
    : (modelCompressor || !!browser) && state.mode === "live" && !!state.runMode && state.runMode !== "claude";

  useEffect(() => {
    emitWire({ type: "stage", stage: progress });
  }, [progress]);

  return (
    <section id="office" aria-labelledby="office-title" className="relative mx-auto max-w-[88rem] px-3 pb-24 pt-24 sm:px-6 lg:px-10">
      <div className="desk px-4 pb-8 pt-8 sm:px-8 sm:pb-10 lg:px-10">
        <header className="relative flex flex-wrap items-end justify-between gap-x-8 gap-y-6 border-b border-walnut-edge pb-6">
          <div>
            <p className="eyebrow">THE OFFICE · STATION 01</p>
            <SplitWords
              as="h2"
              id="office-title"
              text="Send a telegram"
              italicWords={["telegram"]}
              accentClassName="italic text-gas"
              className="mt-4 font-display text-[clamp(2.5rem,6vw,5rem)] font-light leading-[0.95] tracking-[-0.02em] text-cream"
            />
          </div>
          <Operator progress={progress} />
        </header>

        <div className="relative mt-8">
          <PipelineRail progress={progress} faultAt={faultStation(state)} skipReadBack={skipReadBack} modelRun={modelRun} />
        </div>

        <div className="relative mt-10 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10">
          <div className="flex min-w-0 flex-col gap-6">
            <TelegramBlank
              text={text}
              sampleId={sampleId}
              samples={samples}
              maxInputChars={maxInputChars}
              live={live}
              localModes={localModes}
              modelCompressor={modelCompressor}
              browserModel={!!browser}
              mode={mode}
              busy={busy}
              inputError={inputError}
              onText={(t) => {
                setText(t);
                setInputError(undefined);
              }}
              onSample={pickSample}
              onMode={(m) => {
                setOperatorMode(m);
                setInputError(undefined);
              }}
              onSend={send}
            />
            {modelLoad && (
              <p role="status" className="model-load px-4 py-2.5 font-type text-sm">
                {modelLoad}
              </p>
            )}
            {browserNote && (
              <p role="status" className="model-load px-4 py-2.5 text-sm">
                {browserNote}
              </p>
            )}
            {state.mode === "fixture" && state.fixture && <ModeBanner {...state.fixture} />}
            {state.status === "error" && state.error && (
              <div role="alert" className="notice notice-fault px-4 py-3 text-sm text-cream">
                <p>
                  <strong className="notice-title text-lost-tint">Line fault.</strong> {state.error.message}
                </p>
              </div>
            )}
            {state.result && <Receipt key={state.runId} result={state.result} />}
          </div>

          <div className="flex min-w-0 flex-col gap-6">
            {started ? (
              <>
                <TickerTape text={tapeText} busy={busy} onTick={onTick} />
                {(state.compressed || busy) && (
                  <ReadBackSlip
                    segments={split.segments}
                    trailing={split.trailing}
                    decoded={state.decoded}
                    busy={busy && !!state.compressed}
                    skipped={skipReadBack}
                    model={modelRun}
                  />
                )}
                {(state.decoded || state.verdicts) && (
                  <AuditView
                    segments={split.segments}
                    trailing={split.trailing}
                    verdicts={state.verdicts}
                    used={state.restored?.used}
                    busy={busy}
                    ruleChecked={skipReadBack}
                  />
                )}
                {state.result && <FinalMessage text={state.result.finalText} />}
              </>
            ) : (
              <QuietWire busy={busy} />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Presentation only: which rail station was working when the line faulted. */
function faultStation(s: OfficeState): number {
  if (s.verdicts) return 4;
  if (s.decoded) return 3;
  if (s.compressed) return 2;
  if (s.split) return 1;
  return -1; // Nothing went down the wire (e.g. no API key): no station faulted.
}

/** Shown in the output column before anything has been sent. */
function QuietWire({ busy }: { busy: boolean }) {
  return (
    <div className="quiet-wire px-6 py-8 sm:px-8" data-busy={busy}>
      <p className="eyebrow">{busy ? "Incoming" : "Receiving station"}</p>
      <h3 className="mt-3 font-display text-3xl font-light text-cream">{busy ? "Message received. Stand by." : "The wire is quiet"}</h3>
      <svg aria-hidden="true" viewBox="0 0 400 60" preserveAspectRatio="none" className="quiet-wire-svg mt-6 h-12 w-full">
        <path className="quiet-wire-line" d="M14 34 C 90 18, 150 50, 200 34 S 320 18, 386 34" />
        <path className="quiet-wire-pulse" d="M14 34 C 90 18, 150 50, 200 34 S 320 18, 386 34" />
        <circle cx="14" cy="34" r="8" className="quiet-wire-post" />
        <circle cx="386" cy="34" r="8" className="quiet-wire-post" />
      </svg>
      <p className="mt-5 max-w-[52ch] leading-relaxed text-cream-dim">
        Choose a sample or paste a prompt, then send. The tape prints here, the read-back lands below, and the receipt is
        stamped when the audit is done.
      </p>
    </div>
  );
}
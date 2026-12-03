"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { initialOffice, officeReducer, progressOf, type FixtureReason } from "@/lib/client/officeReducer";
import { readNdjson } from "@/lib/client/readNdjson";
import { replayEvents } from "@/lib/client/replayFixture";
import { join } from "@/lib/sentences";
import type { SampleFixture } from "@/lib/types";
import { AuditView } from "./AuditView";
import { FinalMessage } from "./FinalMessage";
import { formatInt } from "./format";
import { ModeBanner } from "./ModeBanner";
import { Operator } from "./Operator";
import { ReadBackSlip } from "./ReadBackSlip";
import { Receipt } from "./Receipt";
import { SounderToggle, useSounder } from "./SounderToggle";
import { TelegramBlank } from "./TelegramBlank";
import { TickerTape } from "./TickerTape";
import { prefersReducedMotion } from "./useReducedMotion";

type Props = { live: boolean; maxInputChars: number; samples: SampleFixture[] };

const REPLAY_GAP_MS = 650;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const NO_RESULT: Record<FixtureReason, string> = {
  no_key: "Live wire down: this server has no API key, so only the samples can run (from recorded results).",
  rate_limited: "The office is busy: the hourly limit for live runs was reached.",
  live_error: "The live run failed.",
};

export function TelegraphOffice({ live, maxInputChars, samples }: Props) {
  const [state, dispatch] = useReducer(officeReducer, initialOffice);
  const firstSample = samples[0];
  const [sampleId, setSampleId] = useState(firstSample?.id ?? "");
  const [text, setText] = useState(firstSample?.text ?? "");
  const [inputError, setInputError] = useState<string>();
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const sounder = useSounder();

  useEffect(() => () => abortRef.current?.abort(), []);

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
    if (text.trim() === "") return setInputError("The telegram blank is empty.");
    if (text.length > maxInputChars) {
      return setInputError(`Telegram too long: the limit is ${formatInt(maxInputChars)} characters; yours is ${formatInt(text.length)}.`);
    }
    const sample = samples.find((s) => s.id === sampleId && s.text === text);
    abortRef.current?.abort();
    if (!live) return fallback(sample, "no_key");

    const runId = ++runRef.current;
    const abort = new AbortController();
    abortRef.current = abort;
    dispatch({ type: "startLive", runId });

    let res: Response;
    try {
      res = await fetch("/api/telegraph", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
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

  return (
    <div className="mx-auto max-w-[88rem] px-4 pb-16 pt-6 sm:px-6 lg:px-10">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b border-wood-edge pb-5">
        <div className="max-w-2xl">
          <h1 className="font-type text-3xl tracking-[0.06em] text-cream sm:text-4xl">Telegraphese</h1>
          <p className="mt-2 max-w-[60ch] text-[0.98rem] leading-relaxed text-cream-dim">
            Telegrams were billed by the word, so senders cut every word they could. For a fee, the office would also read
            the message back. Tokens are billed the same way. This office compresses your prompt, reads it back blind,
            audits every segment and restores anything that lost meaning.
          </p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <Operator progress={progress} />
          <SounderToggle on={sounder.on} onToggle={sounder.toggle} />
        </div>
      </header>

      <main className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-6">
          <TelegramBlank
            text={text}
            sampleId={sampleId}
            samples={samples}
            maxInputChars={maxInputChars}
            live={live}
            busy={busy}
            inputError={inputError}
            onText={(t) => {
              setText(t);
              setInputError(undefined);
            }}
            onSample={pickSample}
            onSend={send}
          />
          {state.mode === "fixture" && state.fixture && <ModeBanner {...state.fixture} />}
          {state.status === "error" && state.error && (
            <div role="alert" className="rounded-[2px] border border-lost-tint/40 bg-lost/15 px-4 py-3 text-sm text-cream">
              <p>
                <strong className="font-type tracking-wide text-lost-tint">Line fault.</strong> {state.error.message}
              </p>
            </div>
          )}
          {state.result && <Receipt result={state.result} />}
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {started ? (
            <>
              <TickerTape text={tapeText} busy={busy} onTick={sounder.on ? sounder.click : undefined} />
              {(state.compressed || busy) && <ReadBackSlip segments={split.segments} trailing={split.trailing} decoded={state.decoded} busy={busy && !!state.compressed} />}
              {(state.decoded || state.verdicts) && (
                <AuditView segments={split.segments} trailing={split.trailing} verdicts={state.verdicts} used={state.restored?.used} busy={busy} />
              )}
              {state.result && <FinalMessage text={state.result.finalText} />}
            </>
          ) : (
            <HowItWorks busy={busy} />
          )}
        </div>
      </main>

      <footer className="mt-16 border-t border-wood-edge pt-5 text-sm text-cream-dim">
        <p>
          Built for Kiroween 2026. Telegraphese Office is an invented name, not a real telegraph company. Savings are counted
          on your own text with Claude&rsquo;s token counter; fidelity labels are LLM-judged.{" "}
          <a className="text-gas underline underline-offset-4 hover:text-cream" href="https://github.com/1devansh/telegraphese">
            Source on GitHub
          </a>
        </p>
      </footer>
    </div>
  );
}

function HowItWorks({ busy }: { busy: boolean }) {
  const steps = [
    ["File", "Your text is split into numbered segments by plain code: sentences, list items, headings. Code blocks stay whole."],
    ["Compress", "The model rewrites each segment in telegraph style, keeping every number, name, rule and identifier."],
    ["Read back", "A second call decodes the telegraphese into plain English without ever seeing your original."],
    ["Audit", "A judge compares each original segment with its read-back: SAFE, RISKY or LOST, with a reason."],
    ["Restore", "Only SAFE segments that are actually shorter are sent compressed. Everything else goes in your words."],
  ];
  return (
    <section aria-labelledby="how-title" className="rounded-[2px] border border-wood-edge bg-wood/60 px-6 py-6 sm:px-8">
      <h2 id="how-title" className="font-type text-lg tracking-wide text-cream">
        {busy ? "Message received. Stand by." : "Notice to customers"}
      </h2>
      <ol className="mt-4 space-y-4">
        {steps.map(([title, body], i) => (
          <li key={title} className="grid grid-cols-[2rem_1fr] gap-x-3">
            <span className="font-type text-gas" aria-hidden="true">
              {i + 1}.
            </span>
            <p className="leading-relaxed text-cream-dim">
              <strong className="font-type font-normal tracking-wide text-cream">{title}.</strong> {body}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-6 border-t border-wood-edge pt-4 text-sm leading-relaxed text-cream-dim">
        The final message is never longer than your original, and the receipt shows real token counts and dollars for your
        text, not a headline claim.
      </p>
    </section>
  );
}

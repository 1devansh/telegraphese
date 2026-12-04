"use client";

import type { Mode, SampleFixture } from "@/lib/types";
import { formatInt } from "./format";
import { useTilt } from "./office/useTilt";

type Props = {
  text: string;
  sampleId: string;
  samples: SampleFixture[];
  maxInputChars: number;
  live: boolean;
  /** Show the operator (compressor mode) toggle. */
  localModes: boolean;
  /** The server compresses free and verified runs with the trained model. */
  modelCompressor?: boolean;
  /** The trained model runs in the visitor's browser for free and verified runs. */
  browserModel?: boolean;
  mode: Mode;
  busy: boolean;
  inputError?: string;
  onText: (t: string) => void;
  onSample: (id: string) => void;
  onMode: (m: Mode) => void;
  onSend: () => void;
};

const RULE_MODES: { id: Mode; label: string }[] = [
  { id: "claude", label: "Claude \u00b7 3 calls" },
  { id: "free", label: "Rules \u00b7 free, 0 calls" },
  { id: "verified", label: "Rules + Claude check \u00b7 2 calls" },
];

const MODEL_MODES: { id: Mode; label: string }[] = [
  { id: "claude", label: "Claude \u00b7 3 calls" },
  { id: "free", label: "Trained model \u00b7 free, 0 LLM calls" },
  { id: "verified", label: "Model + Claude check \u00b7 2 calls" },
];

const BROWSER_MODES: { id: Mode; label: string }[] = [
  { id: "claude", label: "Claude \u00b7 3 calls" },
  { id: "free", label: "Trained model \u00b7 free, runs in your browser" },
  { id: "verified", label: "Model + Claude check \u00b7 2 calls" },
];

function wireNote(live: boolean, mode: Mode, model: boolean, browser: boolean): string {
  if (mode === "free" && browser) {
    return "Browser wire: our compression model (trained on Kiro-labeled prompts) runs on this device, plus the offline rule check; nothing is sent to the office.";
  }
  if (mode === "free" && model) {
    return "Model wire: our compression model (trained on Kiro-labeled prompts) plus the offline rule check; no LLM calls. First run may take ~30 s while the model wakes.";
  }
  if (mode === "free") return "Rules wire: local compressor and rule check, no model calls, about a second.";
  if (!live) return "Live wire down on this server. Samples play recorded runs.";
  if (mode === "verified" && browser) {
    return "Live wire: our compression model runs on this device, then two model calls to read back and audit.";
  }
  if (mode === "verified" && model) {
    return "Live wire: our compression model and the rule check, then two model calls to read back and audit. First run may take ~30 s while the model wakes.";
  }
  if (mode === "verified") return "Live wire: local compressor, then two model calls to read back and audit.";
  return "Live wire: three model calls, about a minute.";
}

/** R10.1: the telegram blank. */
export function TelegramBlank({
  text,
  sampleId,
  samples,
  maxInputChars,
  live,
  localModes,
  modelCompressor = false,
  browserModel = false,
  mode,
  busy,
  inputError,
  onText,
  onSample,
  onMode,
  onSend,
}: Props) {
  const over = text.length > maxInputChars;
  const sample = samples.find((s) => s.id === sampleId);
  const edited = !!sample && sample.text !== text;
  const tiltRef = useTilt<HTMLDivElement>(1.5);
  const options = [...samples.map((s) => ({ id: s.id, title: s.title })), { id: "", title: "Your own message" }];

  return (
    <div ref={tiltRef} className="blank-shadow">
      <form
        aria-labelledby="blank-title"
        className="paper blank perforated px-5 pb-6 pt-9 sm:px-7"
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
      >
        <header className="blank-head flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-4">
          <div>
            <h2 id="blank-title" className="font-display text-[1.85rem] font-semibold leading-none tracking-[0.06em] [font-variant-caps:all-small-caps] sm:text-[2.15rem]">
              TELEGRAPHESE OFFICE
            </h2>
            <p className="mt-1.5 text-sm text-ink-soft">Telegram blank. Charged by the token; every message read back.</p>
          </div>
          <dl className="blank-code font-mono text-[0.7rem] uppercase tracking-[0.12em] text-ink-soft">
            <div>
              <dt>Form</dt>
              <dd className="text-ink">T-1</dd>
            </div>
            <div>
              <dt>Repeat-back</dt>
              <dd className="text-ink">Included</dd>
            </div>
            <div>
              <dt>Charged</dt>
              <dd className="text-ink">By the token</dd>
            </div>
          </dl>
        </header>

        <fieldset className="mt-5 grid gap-2">
          <legend className="mb-2 font-mono text-[0.72rem] font-medium uppercase tracking-[0.18em] text-ink">Sample message</legend>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => (
              <label key={o.id || "own"} className="chip">
                <input
                  type="radio"
                  name="sample"
                  value={o.id}
                  checked={sampleId === o.id}
                  onChange={() => onSample(o.id)}
                  className="chip-input sr-only"
                />
                <span className="chip-face">
                  <svg viewBox="0 0 12 12" aria-hidden="true" className="chip-tick">
                    <path d="M2.5 6.2 5 8.6 9.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {o.title}
                </span>
              </label>
            ))}
          </div>
          <p className="min-h-5 text-sm text-ink-soft">
            {sample
              ? edited
                ? "Edited sample: runs live only; no recorded result."
                : mode === "claude"
                  ? sample.description
                  : `${sample.description} Runs live: recordings are Claude-mode only.`
              : "Paste a prompt, system message or steering file."}
          </p>
        </fieldset>

        {localModes && (
          <fieldset className="mt-3 grid gap-2">
            <legend className="mb-2 font-mono text-[0.72rem] font-medium uppercase tracking-[0.18em] text-ink">Operator</legend>
            <div className="operator-toggle">
              {(browserModel ? BROWSER_MODES : modelCompressor ? MODEL_MODES : RULE_MODES).map((m) => (
                <label key={m.id} className="operator-option">
                  <input
                    type="radio"
                    name="operator-mode"
                    value={m.id}
                    checked={mode === m.id}
                    onChange={() => onMode(m.id)}
                    className="operator-input sr-only"
                  />
                  <span className="operator-face">{m.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className="mt-3 grid gap-1.5">
          <label htmlFor="message" className="font-mono text-[0.72rem] font-medium uppercase tracking-[0.18em] text-ink">
            Message
          </label>
          <textarea
            data-lenis-prevent
            id="message"
            value={text}
            onChange={(e) => onText(e.target.value)}
            spellCheck={false}
            aria-invalid={over || !!inputError}
            aria-describedby="message-count message-error"
            placeholder="WRITE YOUR MESSAGE HERE STOP"
            className="ruled blank-textarea h-72 w-full resize-y rounded-[2px] border border-rule bg-transparent px-3 font-type text-[0.95rem] text-ink placeholder:text-ink-soft sm:h-80"
          />
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <p id="message-error" className="text-lost" aria-live="polite">
              {inputError ?? (over ? `Over the limit by ${formatInt(text.length - maxInputChars)} characters.` : "")}
            </p>
            <p id="message-count" className={`ml-auto font-mono text-xs tabular-nums tracking-wide ${over ? "text-lost" : "text-ink-soft"}`}>
              {formatInt(text.length)} / {formatInt(maxInputChars)} characters
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-dashed border-rule pt-5">
          <p className="max-w-[34ch] text-sm text-ink-soft">
            {wireNote(live, mode, modelCompressor, browserModel)}
          </p>
          <button type="submit" disabled={busy} className="btn-send">
            {busy ? (
              <>
                ON THE WIRE
                <span className="sr-only">{"\u2026"}</span>
                <span aria-hidden="true" className="morse-wait">
                  <span />
                  <span />
                  <span />
                </span>
              </>
            ) : (
              "SEND & READ BACK"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

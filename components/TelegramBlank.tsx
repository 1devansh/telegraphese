"use client";

import type { SampleFixture } from "@/lib/types";
import { formatInt } from "./format";

type Props = {
  text: string;
  sampleId: string;
  samples: SampleFixture[];
  maxInputChars: number;
  live: boolean;
  busy: boolean;
  inputError?: string;
  onText: (t: string) => void;
  onSample: (id: string) => void;
  onSend: () => void;
};

/** R10.1: the telegram blank. */
export function TelegramBlank({ text, sampleId, samples, maxInputChars, live, busy, inputError, onText, onSample, onSend }: Props) {
  const over = text.length > maxInputChars;
  const sample = samples.find((s) => s.id === sampleId);
  const edited = !!sample && sample.text !== text;

  return (
    <form
      aria-labelledby="blank-title"
      className="paper px-5 pb-5 pt-5 sm:px-7"
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b-2 border-double border-ink/60 pb-3">
        <div>
          <h2 id="blank-title" className="font-type text-2xl tracking-[0.08em]">
            TELEGRAPHESE OFFICE
          </h2>
          <p className="mt-0.5 text-sm text-ink-soft">Telegram blank. Charged by the token; every message read back.</p>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-3 font-type text-xs text-ink-soft">
          <dt>Form</dt>
          <dd>T-1</dd>
          <dt>Repeat-back</dt>
          <dd>Included</dd>
        </dl>
      </header>

      <div className="mt-4 grid gap-1.5">
        <label htmlFor="sample" className="font-type text-sm tracking-wide">
          Sample message
        </label>
        <select
          id="sample"
          value={sampleId}
          onChange={(e) => onSample(e.target.value)}
          className="w-full rounded-[2px] border border-rule bg-paper-deep/60 px-3 py-2 text-[0.95rem] text-ink"
        >
          <option value="">Your own message</option>
          {samples.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <p className="min-h-5 text-sm text-ink-soft">
          {sample ? (edited ? "Edited sample: runs live only; no recorded result." : sample.description) : "Paste a prompt, system message or steering file."}
        </p>
      </div>

      <div className="mt-3 grid gap-1.5">
        <label htmlFor="message" className="font-type text-sm tracking-wide">
          Message
        </label>
        <textarea
          id="message"
          value={text}
          onChange={(e) => onText(e.target.value)}
          spellCheck={false}
          aria-invalid={over || !!inputError}
          aria-describedby="message-count message-error"
          placeholder="WRITE YOUR MESSAGE HERE STOP"
          className="ruled h-72 w-full resize-y rounded-[2px] border border-rule bg-transparent px-3 font-type text-[0.95rem] text-ink placeholder:text-ink-soft/70 sm:h-80"
        />
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <p id="message-error" className="text-lost" aria-live="polite">
            {inputError ?? (over ? `Over the limit by ${formatInt(text.length - maxInputChars)} characters.` : "")}
          </p>
          <p id="message-count" className={`ml-auto font-type tabular-nums ${over ? "text-lost" : "text-ink-soft"}`}>
            {formatInt(text.length)} / {formatInt(maxInputChars)} characters
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-rule pt-4">
        <p className="max-w-[34ch] text-sm text-ink-soft">
          {live ? "Live wire: three model calls, about a minute." : "Live wire down on this server. Samples play recorded runs."}
        </p>
        <button
          type="submit"
          disabled={busy}
          className="rounded-[2px] border-2 border-stamp px-5 py-2 font-type text-base tracking-[0.12em] text-stamp transition-[background-color,color,transform] duration-150 hover:bg-stamp hover:text-paper active:translate-y-px disabled:cursor-wait disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-stamp"
        >
          {busy ? "ON THE WIRE\u2026" : "SEND & READ BACK"}
        </button>
      </div>
    </form>
  );
}

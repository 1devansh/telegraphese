"use client";

import { useEffect, useState } from "react";

/** R4.4: the final text with a one-click copy; confirmation is in text. */
export function FinalMessage({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => setState("idle"), [text]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <section aria-labelledby="final-title" className="paper slip-in px-5 pb-5 pt-4 sm:px-7">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-rule pb-2">
        <div>
          <h2 id="final-title" className="font-type text-lg tracking-wide">
            Message as sent
          </h2>
          <p className="text-sm text-ink-soft">Telegraphese where it was safe and shorter; your words everywhere else.</p>
        </div>
        <button
          type="button"
          onClick={copy}
          className="rounded-[2px] border border-ink bg-ink px-4 py-1.5 font-type text-sm tracking-wider text-paper transition-colors hover:bg-ink-soft"
        >
          {state === "copied" ? "Copied" : "Copy message"}
        </button>
      </header>
      <p className="sr-only" aria-live="polite">
        {state === "copied" ? "Message copied to the clipboard." : state === "failed" ? "Copy failed. Select the text and copy it manually." : ""}
      </p>
      {state === "failed" && <p className="mb-2 text-sm text-lost">Copy failed. Select the text below and copy it manually.</p>}
      <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-type text-[0.95rem] leading-relaxed">{text}</pre>
    </section>
  );
}

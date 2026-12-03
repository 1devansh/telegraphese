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
    <section aria-labelledby="final-title" className="paper final-card slip-drop px-5 pb-5 pt-5 sm:px-7">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b-2 border-double border-ink/50 pb-3">
        <div>
          <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.18em] text-ink-soft">Final message</p>
          <h2 id="final-title" className="font-type text-xl tracking-wide">
            Message as sent
          </h2>
          <p className="text-sm text-ink-soft">Telegraphese where it was safe and shorter; your words everywhere else.</p>
        </div>
        <button type="button" onClick={copy} className="btn-brass" data-copied={state === "copied"}>
          {state === "copied" ? (
            <>
              <svg viewBox="0 0 12 12" aria-hidden="true" className="h-3.5 w-3.5">
                <path d="M2.5 6.2 5 8.6 9.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Copied
            </>
          ) : (
            "Copy message"
          )}
        </button>
      </header>
      <p className="sr-only" aria-live="polite">
        {state === "copied" ? "Message copied to the clipboard." : state === "failed" ? "Copy failed. Select the text and copy it manually." : ""}
      </p>
      {state === "failed" && <p className="mb-2 text-sm text-lost">Copy failed. Select the text below and copy it manually.</p>}
      <pre data-lenis-prevent className="final-text max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-type text-[0.95rem] leading-relaxed">{text}</pre>
    </section>
  );
}

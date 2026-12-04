"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import type { Mode, PipelineResult } from "@/lib/types";
import { formatInt, formatUsd } from "./format";
import { LabelTag } from "./LabelTag";
import { useCountUp } from "./office/useCountUp";
import { useSounderContext } from "./site/SounderContext";

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline gap-2 ${strong ? "text-[1.05rem]" : ""}`}>
      <dt className="shrink-0">{label}</dt>
      <span aria-hidden="true" className="min-w-4 flex-1 translate-y-[-0.2em] border-b border-dotted border-ink-soft/60" />
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

/** Ink flecks thrown off by the stamp; [x, y] offsets in rem and a size. */
const SPECKS: [number, number, number][] = [
  [-4.2, -1.6, 0.32],
  [-3.4, 1.9, 0.22],
  [-1.2, -2.6, 0.18],
  [1.8, -2.3, 0.26],
  [4.4, -0.9, 0.2],
  [4.9, 1.6, 0.3],
  [2.2, 2.6, 0.16],
  [-0.6, 2.9, 0.24],
  [-5.2, 0.4, 0.14],
];

const OPERATOR: Record<Mode, string> = {
  claude: "Claude \u00b7 3 calls",
  free: "Rules \u00b7 free, 0 calls",
  verified: "Rules + Claude check \u00b7 2 calls",
};

const MODEL_OPERATOR: Record<Mode, string> = {
  ...OPERATOR,
  free: "Trained model \u00b7 free, 0 LLM calls",
  verified: "Model + Claude check \u00b7 2 calls",
};

/** Which compressor wrote the telegraphese; null for Claude runs. */
function compressorLine(r: PipelineResult["receipt"]): string | null {
  if (r.compressor === "model") return `Compressor: Kiro-trained model${r.compressorModel ? ` (${r.compressorModel})` : ""}`;
  if (r.compressor === "rules") return r.compressorFallback ? "Compressor: rules (model unavailable)" : "Compressor: rules";
  return null;
}

/** R5 / R10.5: the stamped receipt. */
export function Receipt({ result }: { result: PipelineResult }) {
  const r = result.receipt;
  const mode: Mode = result.mode ?? "claude";
  const estimated = r.tokensEstimated === true;
  const operator = (r.compressor === "model" ? MODEL_OPERATOR : OPERATOR)[mode];
  const compressor = compressorLine(r);
  const restored = result.segments.filter((s) => s.label !== "SAFE").length;
  const keptOriginal = result.segments.filter((s) => s.used === "original" && s.kind !== "verbatim").length;
  const count = useCountUp(r.percentSaved);
  const { click } = useSounderContext();
  const clickRef = useRef(click);
  const firedRef = useRef(false);
  useEffect(() => {
    clickRef.current = click;
  }, [click]);

  // One sounder click when the stamp lands (click() is silent unless the sounder is on).
  useEffect(() => {
    if (count.done && !firedRef.current) {
      firedRef.current = true;
      clickRef.current();
    }
  }, [count.done]);

  const sentShare = r.tokens.original > 0 ? Math.max(0, Math.min(100, (r.tokens.final / r.tokens.original) * 100)) : 100;

  return (
    <div className={`receipt-shadow ${count.done ? "receipt-shake" : ""}`}>
      <section aria-labelledby="receipt-title" className="paper receipt slip-drop relative overflow-hidden px-6 pb-10 pt-5 font-type">
        <header className="border-b-2 border-double border-ink/60 pb-3 text-center">
          <h2 id="receipt-title" className="text-lg tracking-[0.12em]">
            RECEIPT
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            {r.model}
            {r.price ? ` at $${r.price.inputPerMTok} per 1M input tokens` : ""}
          </p>
          <p className="mt-1 font-mono text-[0.68rem] uppercase tracking-[0.18em] text-ink-soft">
            Operator: {operator}
            {estimated ? " \u00b7 tokens estimated" : ""}
          </p>
          {compressor && <p className="mt-0.5 break-words font-mono text-[0.68rem] tracking-[0.06em] text-ink-soft">{compressor}</p>}
        </header>

        <div className="relative mt-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div>
            <p className="font-mono text-[0.7rem] font-medium uppercase tracking-[0.18em] text-ink-soft">Saved, after restore</p>
            <p className="receipt-figure font-display font-light leading-none tracking-[-0.03em] text-ink">
              <span className="sr-only">{r.percentSaved.toFixed(1)}%</span>
              <span aria-hidden="true" className="tabular-nums">
                {count.value.toFixed(1)}
                <span className="receipt-figure-pct">%</span>
              </span>
            </p>
          </div>

          <div className="relative mb-1 mr-1 min-h-[4.5rem] min-w-[9rem]" aria-hidden="true">
            {count.done && (
              <>
                <div className="stamp stamp-slam px-3 py-1.5 text-center leading-tight">
                  <span className="block text-[0.7rem] tracking-[0.2em]">{mode === "free" ? "RULE CHECKED" : "READ BACK"}</span>
                  <span className="block text-2xl tracking-wide">{r.percentSaved.toFixed(0)}% SAVED</span>
                </div>
                {SPECKS.map(([x, y, s], i) => (
                  <span
                    key={i}
                    className="ink-speck"
                    style={{ "--x": `${x}rem`, "--y": `${y}rem`, "--s": `${s}rem` } as CSSProperties}
                  />
                ))}
              </>
            )}
          </div>
        </div>

        <div aria-hidden="true" className="mt-5 grid gap-2 text-sm">
          <div className="receipt-bar-row">
            <span className="w-16 shrink-0">Original</span>
            <span className="receipt-bar-track">
              <span className="receipt-bar receipt-bar-original" style={{ width: "100%" }} />
            </span>
            <span className="w-20 shrink-0 text-right tabular-nums">{formatInt(r.tokens.original)} tok</span>
          </div>
          <div className="receipt-bar-row">
            <span className="w-16 shrink-0">Sent</span>
            <span className="receipt-bar-track">
              <span className="receipt-bar receipt-bar-sent" style={{ width: `${sentShare}%` }} />
            </span>
            <span className="w-20 shrink-0 text-right tabular-nums">{formatInt(r.tokens.final)} tok</span>
          </div>
        </div>

        <dl className="mt-5 space-y-1.5 border-t border-dashed border-rule pt-4 text-[0.95rem]">
          <Row label="Original" value={`${formatInt(r.tokens.original)} tok`} />
          <Row label="All telegraphese" value={`${formatInt(r.tokens.compressed)} tok`} />
          <Row label="Sent, after restore" value={`${formatInt(r.tokens.final)} tok`} strong />
          <Row label="Saved" value={`${r.percentSaved.toFixed(1)}%`} strong />
          {r.dollarsSavedPerCall !== null && r.dollarsSavedPer1000 !== null ? (
            <>
              <Row label="Saved per call" value={formatUsd(r.dollarsSavedPerCall)} />
              <Row label="Per 1,000 calls" value={formatUsd(r.dollarsSavedPer1000)} strong />
            </>
          ) : (
            <p className="text-sm text-ink-soft">No price on file for this model, so dollar figures are unavailable.</p>
          )}
        </dl>

        <div className="mt-4 border-t border-dashed border-rule pt-3">
          <p className="text-[0.95rem]">{r.fidelityLabel}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span>
              <LabelTag label="SAFE" /> {r.counts.SAFE}
            </span>
            <span>
              <LabelTag label="RISKY" /> {r.counts.RISKY}
            </span>
            <span>
              <LabelTag label="LOST" /> {r.counts.LOST}
            </span>
          </p>
          <p className="mt-2 text-sm text-ink-soft">
            {restored > 0
              ? `${restored} flagged segment${restored === 1 ? "" : "s"} restored in your original words.`
              : "Nothing flagged; nothing needed restoring."}{" "}
            {keptOriginal > restored ? `${keptOriginal - restored} SAFE segment${keptOriginal - restored === 1 ? " was" : "s were"} kept original because compressing saved no tokens.` : ""}
          </p>
          {result.finalGuardApplied && (
            <p className="mt-2 text-sm text-lost">
              The joined message counted more tokens than your original, so the original is sent unchanged.
            </p>
          )}
        </div>

        <p className="mt-4 font-serif text-xs leading-relaxed text-ink-soft">
          {estimated ? (
            <>
              Tokens estimated locally at about four characters per token, because this server has no access to
              Claude&rsquo;s counter. Real counts will differ.
            </>
          ) : (
            <>
              Tokens counted by Claude&rsquo;s own counter (<code>messages.countTokens</code>). Each count includes a few tokens of
              message framing, so the % saved slightly understates the real saving.
            </>
          )}{" "}
          {mode === "free"
            ? "Fidelity is checked by offline rules (numbers, negations, rule words, names, code and links kept), not by a model, and not guaranteed."
            : "Fidelity is judged by a model, not guaranteed."}
        </p>
      </section>
    </div>
  );
}

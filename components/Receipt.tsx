import type { PipelineResult } from "@/lib/types";
import { formatInt, formatUsd } from "./format";
import { LabelTag } from "./LabelTag";

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline gap-2 ${strong ? "text-[1.05rem]" : ""}`}>
      <dt className="shrink-0">{label}</dt>
      <span aria-hidden="true" className="min-w-4 flex-1 translate-y-[-0.2em] border-b border-dotted border-ink-soft/60" />
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

/** R5 / R10.5: the stamped receipt. */
export function Receipt({ result }: { result: PipelineResult }) {
  const r = result.receipt;
  const restored = result.segments.filter((s) => s.label !== "SAFE").length;
  const keptOriginal = result.segments.filter((s) => s.used === "original" && s.kind !== "verbatim").length;

  return (
    <section aria-labelledby="receipt-title" className="paper slip-in relative overflow-hidden px-6 pb-6 pt-5 font-type">
      <header className="border-b-2 border-double border-ink/60 pb-3 text-center">
        <h2 id="receipt-title" className="text-lg tracking-[0.12em]">
          RECEIPT
        </h2>
        <p className="mt-1 text-xs text-ink-soft">
          {r.model}
          {r.price ? ` at $${r.price.inputPerMTok} per 1M input tokens` : ""}
        </p>
      </header>

      <dl className="mt-4 space-y-1.5 text-[0.95rem]">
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

      <div className="-mb-1 mt-3 flex justify-end pr-2" aria-hidden="true">
        <div className="stamp stamp-in px-3 py-1.5 text-center leading-tight">
          <span className="block text-[0.7rem] tracking-[0.2em]">READ BACK</span>
          <span className="block text-2xl tracking-wide">{r.percentSaved.toFixed(0)}% SAVED</span>
        </div>
      </div>

      <div className="mt-3 border-t border-dashed border-rule pt-3">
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
        Tokens counted by Claude&rsquo;s own counter (<code>messages.countTokens</code>). Each count includes a few tokens of
        message framing, so the % saved slightly understates the real saving. Fidelity is judged by a model, not
        guaranteed.
      </p>

    </section>
  );
}

import type { Decoded, Segment } from "@/lib/types";

type Props = {
  segments: Segment[];
  trailing: string;
  decoded?: Decoded[];
  busy: boolean;
  /** Rules mode: no read-back call is made; the offline rule check stands in. */
  skipped?: boolean;
  /** The trained model compressed this run (rather than the rules). */
  model?: boolean;
};

/** R10.3: the decoded text, printed on a second form. */
export function ReadBackSlip({ segments, trailing, decoded, busy, skipped = false, model = false }: Props) {
  const byId = new Map(decoded?.map((d) => [d.id, d.decoded]));
  const text = decoded
    ? segments
        .map((s) => {
          if (s.kind === "verbatim") return s.prefix + s.text;
          const d = byId.get(s.id);
          return s.prefix + (d === undefined ? "[no text returned]" : d || "[nothing read back]");
        })
        .join("") + trailing
    : "";

  return (
    <section aria-labelledby="slip-title" className="paper slip-carbon slip-drop px-5 pb-5 pt-4 sm:px-7">
      <header className="mb-3 flex items-center gap-4 border-b border-dashed border-rule pb-3">
        <span aria-hidden="true" className="postmark">
          <span className="postmark-top">Telegraphese</span>
          <span className="postmark-mid">Received</span>
          <span className="postmark-top">Office</span>
        </span>
        <div className="min-w-0">
          <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.18em] text-ink-soft">Received {"\u00b7"} Carbon copy</p>
          <h2 id="slip-title" className="font-type text-lg tracking-wide">
            Read-back slip
          </h2>
          <p className="text-sm text-ink-soft">Decoded by a second clerk who never saw your original.</p>
        </div>
      </header>
      {skipped ? (
        <p className="font-type text-ink-soft">
          {model ? "Skipped in model mode" : "Skipped in rules mode"}: no read-back call is made. An offline rule check stands in, confirming that every number,
          negation, rule word, name, code span and link survived the rewrite.
        </p>
      ) : decoded ? (
        <p data-lenis-prevent className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-type text-[0.95rem] leading-relaxed">{text}</p>
      ) : (
        <p className="font-type text-ink-soft">{busy ? "Awaiting the read-back\u2026" : "No read-back yet."}</p>
      )}
    </section>
  );
}

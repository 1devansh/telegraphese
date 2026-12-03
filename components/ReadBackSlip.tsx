import type { Decoded, Segment } from "@/lib/types";

type Props = { segments: Segment[]; trailing: string; decoded?: Decoded[]; busy: boolean };

/** R10.3: the decoded text, printed on a second form. */
export function ReadBackSlip({ segments, trailing, decoded, busy }: Props) {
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
    <section aria-labelledby="slip-title" className="paper slip-in px-5 pb-5 pt-4 sm:px-7">
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-dashed border-rule pb-2">
        <h2 id="slip-title" className="font-type text-lg tracking-wide">
          Read-back slip
        </h2>
        <p className="text-sm text-ink-soft">Decoded by a second clerk who never saw your original.</p>
      </header>
      {decoded ? (
        <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-type text-[0.95rem] leading-relaxed">{text}</p>
      ) : (
        <p className="font-type text-ink-soft">{busy ? "Awaiting the read-back\u2026" : "No read-back yet."}</p>
      )}
    </section>
  );
}

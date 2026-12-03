"use client";

import { useState } from "react";
import type { Label, Segment, Used, Verdict } from "@/lib/types";
import { LabelTag } from "./LabelTag";

type Props = {
  segments: Segment[];
  trailing: string;
  verdicts?: Verdict[];
  used?: { id: number; used: Used }[];
  busy: boolean;
};

const ORDER: Label[] = ["SAFE", "RISKY", "LOST"];
const MEANING: Record<Label, string> = {
  SAFE: "meaning kept",
  RISKY: "weakened or ambiguous",
  LOST: "fact or rule missing",
};

/** R10.4: the original text, each segment marked with its verdict; reason on hover and focus. */
export function AuditView({ segments, trailing, verdicts, used, busy }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const byId = new Map(verdicts?.map((v) => [v.id, v]));
  const usedById = new Map(used?.map((u) => [u.id, u.used]));
  const counts = { SAFE: 0, RISKY: 0, LOST: 0 };
  verdicts?.forEach((v) => counts[v.label]++);

  const activeVerdict = active !== null ? byId.get(active) : undefined;
  const activeUsed = active !== null ? usedById.get(active) : undefined;

  return (
    <section aria-labelledby="audit-title" className="paper slip-in px-5 pb-5 pt-4 sm:px-7">
      <header className="mb-3 border-b border-dashed border-rule pb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="audit-title" className="font-type text-lg tracking-wide">
            Audit
          </h2>
          <p className="text-sm text-ink-soft">Your original, judged segment by segment against the read-back.</p>
        </div>
        {verdicts && (
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Verdict counts">
            {ORDER.map((l) => (
              <li key={l} className="flex items-center gap-1.5">
                <span className={`mark mark-${l} cursor-default px-1.5`} aria-hidden="true">
                  {counts[l]}
                </span>
                <LabelTag label={l} />
                <span className="text-ink-soft">{MEANING[l]}</span>
              </li>
            ))}
          </ul>
        )}
      </header>

      {verdicts ? (
        <>
          <div className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap break-words text-[0.98rem] leading-[1.9]">
            {segments.map((s) => {
              const v = byId.get(s.id);
              if (!v) return <span key={s.id}>{s.prefix + s.text}</span>;
              return (
                <span key={s.id}>
                  {s.prefix}
                  <span
                    tabIndex={0}
                    role="button"
                    aria-describedby="audit-note"
                    aria-label={`Segment ${s.id}, ${v.label}: ${v.reason}`}
                    data-active={active === s.id}
                    className={`mark mark-${v.label}`}
                    onMouseEnter={() => setActive(s.id)}
                    onFocus={() => setActive(s.id)}
                    onClick={() => setActive(s.id)}
                  >
                    <LabelTag label={v.label} className="mr-1" />
                    {s.text}
                  </span>
                </span>
              );
            })}
            {trailing}
          </div>
          <div
            id="audit-note"
            aria-live="polite"
            className="mt-4 min-h-[4.5rem] rounded-[2px] border border-rule bg-paper-deep/70 px-4 py-3 text-sm"
          >
            {activeVerdict ? (
              <>
                <p className="flex flex-wrap items-center gap-2 font-type">
                  <span>Segment {active}</span>
                  <LabelTag label={activeVerdict.label} />
                  {activeUsed && (
                    <span className="text-ink-soft">
                      {activeUsed === "compressed" ? "Sent compressed" : "Sent in your original words"}
                    </span>
                  )}
                </p>
                <p className="mt-1">{activeVerdict.reason}</p>
              </>
            ) : (
              <p className="text-ink-soft">Hover over or tab to any segment to read the judge&rsquo;s reason.</p>
            )}
          </div>
        </>
      ) : (
        <p className="font-type text-ink-soft">{busy ? "The audit clerk is comparing\u2026" : "No audit yet."}</p>
      )}
    </section>
  );
}

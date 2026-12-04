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
  /** Rules mode: verdicts come from the offline rule check, not a model judge. */
  ruleChecked?: boolean;
};

const ORDER: Label[] = ["SAFE", "RISKY", "LOST"];
const MEANING: Record<Label, string> = {
  SAFE: "meaning kept",
  RISKY: "weakened or ambiguous",
  LOST: "fact or rule missing",
};

/** R10.4: the original text, each segment marked with its verdict; reason on hover and focus. */
export function AuditView({ segments, trailing, verdicts, used, busy, ruleChecked = false }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const byId = new Map(verdicts?.map((v) => [v.id, v]));
  const usedById = new Map(used?.map((u) => [u.id, u.used]));
  const counts = { SAFE: 0, RISKY: 0, LOST: 0 };
  verdicts?.forEach((v) => counts[v.label]++);

  const activeVerdict = active !== null ? byId.get(active) : undefined;
  const activeUsed = active !== null ? usedById.get(active) : undefined;

  return (
    <section aria-labelledby="audit-title" className="paper slip-drop px-5 pb-5 pt-4 sm:px-7">
      <header className="mb-3 border-b border-dashed border-rule pb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="audit-title" className="font-type text-lg tracking-wide">
            Audit
          </h2>
          <p className="text-sm text-ink-soft">
            {ruleChecked
              ? "Your original, checked segment by segment for every must-never-change item."
              : "Your original, judged segment by segment against the read-back."}
          </p>
        </div>
        {verdicts && (
          <ul className="mt-3 grid grid-cols-3 gap-2 text-sm" aria-label="Verdict counts">
            {ORDER.map((l) => (
              <li key={l} className={`ledger ledger-${l}`}>
                <LabelTag label={l} />
                <span className="ledger-count font-display tabular-nums">{counts[l]}</span>
                <span className="text-[0.8rem] leading-snug text-ink-soft">{MEANING[l]}</span>
              </li>
            ))}
          </ul>
        )}
      </header>

      {verdicts ? (
        <>
          <div data-lenis-prevent className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap break-words text-[0.98rem] leading-[1.9]">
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
            className="inspector-note mt-6 min-h-[4.5rem] px-4 pb-3 pt-4 text-sm"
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
              <p className="text-ink-soft">
                Hover over or tab to any segment to read {ruleChecked ? "the rule check\u2019s" : "the judge\u2019s"} reason.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="font-type text-ink-soft">{busy ? (ruleChecked ? "The rule clerk is checking\u2026" : "The audit clerk is comparing\u2026") : "No audit yet."}</p>
      )}
    </section>
  );
}

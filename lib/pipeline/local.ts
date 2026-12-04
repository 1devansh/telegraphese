// Meaning check for the local compressor modes: the offline invariant check, as verdicts.

import { checkInvariants } from "../local/invariants";
import type { Segment, Verdict } from "../types";
import { REASONS } from "./reasons";

export const RULE_REASONS = {
  pass: "Rule check: every number, negation, rule word and name kept",
  unchanged: "Unchanged",
} as const;

const MAX_LISTED = 4;

/** SAFE when verbatim, unchanged or every invariant survived; LOST naming what went missing. */
export function ruleVerdict(segment: Segment, compressed: string): Verdict {
  const { id } = segment;
  if (segment.kind === "verbatim") return { id, label: "SAFE", reason: REASONS.verbatim };
  if (compressed === segment.text) return { id, label: "SAFE", reason: RULE_REASONS.unchanged };
  const check = checkInvariants(segment.text, compressed);
  if (check.ok) return { id, label: "SAFE", reason: RULE_REASONS.pass };
  return { id, label: "LOST", reason: `Rule check: lost ${check.missing.slice(0, MAX_LISTED).join(", ")}` };
}

export function fidelityLabelFor(mode: "free" | "verified", safe: number, total: number, compressor: "rules" | "model" = "rules"): string {
  if (compressor === "model") {
    return mode === "free"
      ? `Model-compressed, rule-checked: ${safe} of ${total} segments kept every must-never-change item`
      : `Model-compressed, rule-checked, then LLM-judged: ${safe} of ${total} segments SAFE`;
  }
  return mode === "free"
    ? `Rule-checked: ${safe} of ${total} segments kept every must-never-change item`
    : `Rule-checked, then LLM-judged: ${safe} of ${total} segments SAFE`;
}

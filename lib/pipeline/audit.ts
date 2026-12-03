// Audit: per-segment SAFE / RISKY / LOST (design §3.4, R3).

import { LlmError, type LlmProvider } from "../llm";
import type { Segment, Verdict } from "../types";
import { parseVerdicts } from "./parse";
import { AUDIT_SCHEMA, AUDIT_SYSTEM, MAX_OUTPUT_TOKENS } from "./prompts";

export const REASONS = {
  verbatim: "Kept verbatim (code or markup)",
  omitted: "Compressor returned no text; original kept",
  emptyDecoded: "Read-back returned nothing",
  judgeUnavailable: "Judge unavailable; original kept",
} as const;

export type AuditInput = {
  segments: Segment[];
  omitted: Set<number>;
  /** Decoded text for every segment that went to read-back. */
  decoded: Map<number, string>;
};

type Triple = { id: number; original: string; decoded: string };

async function judge(llm: LlmProvider, triples: Triple[]) {
  try {
    const raw = await llm.json({
      stage: "audit",
      system: AUDIT_SYSTEM,
      user: JSON.stringify(triples),
      schema: AUDIT_SCHEMA,
      effort: "medium",
      maxTokens: MAX_OUTPUT_TOKENS,
    });
    return parseVerdicts(
      raw,
      triples.map((t) => t.id),
    );
  } catch (err) {
    // Any judge failure is recoverable: unjudged segments become RISKY and keep their original.
    if (err instanceof LlmError) return { verdicts: new Map(), missing: triples.map((t) => t.id) };
    throw err;
  }
}

export async function audit(llm: LlmProvider, { segments, omitted, decoded }: AuditInput): Promise<Verdict[]> {
  const fixed = new Map<number, Verdict>();
  const toJudge: Triple[] = [];

  for (const s of segments) {
    if (s.kind === "verbatim") fixed.set(s.id, { id: s.id, label: "SAFE", reason: REASONS.verbatim });
    else if (omitted.has(s.id)) fixed.set(s.id, { id: s.id, label: "RISKY", reason: REASONS.omitted });
    else {
      const d = decoded.get(s.id) ?? "";
      if (d.trim() === "") fixed.set(s.id, { id: s.id, label: "LOST", reason: REASONS.emptyDecoded });
      else toJudge.push({ id: s.id, original: s.text, decoded: d });
    }
  }

  if (toJudge.length > 0) {
    const first = await judge(llm, toJudge);
    const judged = new Map(first.verdicts);
    if (first.missing.length > 0) {
      const retry = await judge(
        llm,
        toJudge.filter((t) => first.missing.includes(t.id)),
      );
      for (const [id, v] of retry.verdicts) judged.set(id, v);
    }
    for (const t of toJudge) {
      const v = judged.get(t.id);
      fixed.set(t.id, v ? { id: t.id, ...v } : { id: t.id, label: "RISKY", reason: REASONS.judgeUnavailable });
    }
  }

  return segments.map((s) => fixed.get(s.id)!);
}

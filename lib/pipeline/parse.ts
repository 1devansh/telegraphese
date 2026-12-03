// Validators for model JSON (design §3.2–3.4). Model output is untrusted: check every field.

import type { Label } from "../types";

export const MAX_REASON_CHARS = 160;

function entries(raw: unknown, listKey: string): Record<string, unknown>[] {
  if (!raw || typeof raw !== "object") return [];
  const list = (raw as Record<string, unknown>)[listKey];
  if (!Array.isArray(list)) return [];
  return list.filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
}

/** Collects `{id, [field]: string}` entries for expected ids; first value wins; blanks are omitted. */
function textById(raw: unknown, listKey: string, field: string, expected: Iterable<number>): Map<number, string> {
  const want = new Set(expected);
  const out = new Map<number, string>();
  for (const e of entries(raw, listKey)) {
    const id = e.id;
    const value = e[field];
    if (typeof id !== "number" || !want.has(id) || out.has(id)) continue;
    if (typeof value !== "string" || value.trim() === "") continue;
    out.set(id, value);
  }
  return out;
}

/** R1.5: unknown ids ignored; missing or blank ids are reported as omitted. */
export function parseCompressed(raw: unknown, expectedIds: number[]): { compressed: Map<number, string>; omitted: Set<number> } {
  const compressed = textById(raw, "segments", "compressed", expectedIds);
  const omitted = new Set(expectedIds.filter((id) => !compressed.has(id)));
  return { compressed, omitted };
}

/** R2.3: a missing id decodes to "". */
export function parseDecoded(raw: unknown, expectedIds: number[]): Map<number, string> {
  const found = textById(raw, "segments", "decoded", expectedIds);
  return new Map(expectedIds.map((id) => [id, found.get(id) ?? ""]));
}

export function cleanReason(reason: string): string {
  const oneLine = reason.replace(/\s+/g, " ").trim();
  return oneLine.length <= MAX_REASON_CHARS ? oneLine : oneLine.slice(0, MAX_REASON_CHARS - 1).trimEnd() + "\u2026";
}

const LABELS = new Set<Label>(["SAFE", "RISKY", "LOST"]);

/** R3.4–R3.5: returns valid verdicts for expected ids, plus the ids still missing. */
export function parseVerdicts(
  raw: unknown,
  expectedIds: number[],
): { verdicts: Map<number, { label: Label; reason: string }>; missing: number[] } {
  const want = new Set(expectedIds);
  const verdicts = new Map<number, { label: Label; reason: string }>();
  for (const e of entries(raw, "verdicts")) {
    const { id, label, reason } = e;
    if (typeof id !== "number" || !want.has(id) || verdicts.has(id)) continue;
    if (typeof label !== "string" || !LABELS.has(label as Label)) continue;
    if (typeof reason !== "string" || reason.trim() === "") continue;
    verdicts.set(id, { label: label as Label, reason: cleanReason(reason) });
  }
  return { verdicts, missing: expectedIds.filter((id) => !verdicts.has(id)) };
}

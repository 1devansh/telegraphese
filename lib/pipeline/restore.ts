// Restore (design §3.6, R4). Pure: token counts are passed in.

import type { Label, Used } from "../types";

export type RestoreRow = { id: number; prefix: string; original: string; compressed: string; label: Label };
export type Choice = { id: number; used: Used; text: string };
export type Restored = { choices: Choice[]; finalText: string };

/** Token count lookup. `undefined` means unknown, and unknown always keeps the original. */
export type CountLookup = (text: string) => number | undefined;

export function chooseFor(row: RestoreRow, count: CountLookup): Used {
  if (row.label !== "SAFE") return "original";
  const c = count(row.compressed);
  const o = count(row.original);
  if (c === undefined || o === undefined) return "original";
  return c < o ? "compressed" : "original";
}

export function restore(rows: RestoreRow[], trailing: string, count: CountLookup): Restored {
  const choices = rows.map((row): Choice => {
    const used = chooseFor(row, count);
    return { id: row.id, used, text: used === "compressed" ? row.compressed : row.original };
  });
  const finalText = rows.map((r, i) => r.prefix + choices[i].text).join("") + trailing;
  return { choices, finalText };
}

/**
 * R4.3: if the joined final text counts more tokens than the original (per-segment counts
 * do not sum exactly), fall back to the original text everywhere.
 */
export function applyFinalGuard(
  restored: Restored,
  rows: RestoreRow[],
  originalText: string,
  tokens: { original: number; final: number },
): Restored & { applied: boolean } {
  if (tokens.final <= tokens.original) return { ...restored, applied: false };
  return {
    choices: rows.map((r) => ({ id: r.id, used: "original", text: r.original })),
    finalText: originalText,
    applied: true,
  };
}

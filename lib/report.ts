// Plain-text verify report for the steering hook (R8).

import type { PipelineResult } from "./types";

export function verifyReport(file: string, r: PipelineResult): string {
  const rc = r.receipt;
  const flagged = r.segments.filter((s) => s.label !== "SAFE");
  const lines = [
    `Telegraphese verify: ${file}`,
    `  ${rc.fidelityLabel}: SAFE ${rc.counts.SAFE}, RISKY ${rc.counts.RISKY}, LOST ${rc.counts.LOST}`,
    `  Tokens: ${rc.tokens.original} -> ${rc.tokens.final} (${rc.percentSaved}% saved if compressed with restore)`,
  ];
  if (flagged.length) {
    lines.push("  Would be kept in original words:");
    for (const s of flagged) lines.push(`    [${s.label}] #${s.id} ${s.reason}`);
  }
  lines.push("  Report only: the file was not changed.");
  return lines.join("\n");
}

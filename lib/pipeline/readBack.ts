// Read-back: telegraphese -> plain English (design §3.3, R2).
// This function only ever receives compressed text, so it cannot leak the original.

import type { LlmProvider } from "../llm";
import type { Compressed } from "../types";
import { parseDecoded } from "./parse";
import { MAX_OUTPUT_TOKENS, READBACK_SCHEMA, READBACK_SYSTEM } from "./prompts";

/** `items` must already exclude verbatim and omitted segments (R2.2). Missing ids decode to "". */
export async function readBack(llm: LlmProvider, items: Compressed[]): Promise<Map<number, string>> {
  if (items.length === 0) return new Map();
  const raw = await llm.json({
    stage: "readBack",
    system: READBACK_SYSTEM,
    user: JSON.stringify(items.map(({ id, compressed }) => ({ id, text: compressed }))),
    schema: READBACK_SCHEMA,
    effort: "low",
    maxTokens: MAX_OUTPUT_TOKENS,
  });
  return parseDecoded(
    raw,
    items.map((i) => i.id),
  );
}

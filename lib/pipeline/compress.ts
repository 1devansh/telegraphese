// Compress: original segments -> telegraphese (design §3.2, R1.3–R1.5).

import type { LlmProvider } from "../llm";
import type { Segment } from "../types";
import { parseCompressed } from "./parse";
import { COMPRESS_SCHEMA, COMPRESS_SYSTEM, MAX_OUTPUT_TOKENS } from "./prompts";

export type CompressResult = {
  /** Compressed text for every segment id; verbatim and omitted segments map to their original. */
  compressed: Map<number, string>;
  /** Ids the model did not return (R1.5). */
  omitted: Set<number>;
};

export async function compress(llm: LlmProvider, segments: Segment[]): Promise<CompressResult> {
  const toSend = segments.filter((s) => s.kind !== "verbatim");
  let parsed = { compressed: new Map<number, string>(), omitted: new Set<number>() };

  if (toSend.length > 0) {
    const raw = await llm.json({
      stage: "compress",
      system: COMPRESS_SYSTEM,
      user: JSON.stringify(toSend.map(({ id, text }) => ({ id, text }))),
      schema: COMPRESS_SCHEMA,
      effort: "low",
      maxTokens: MAX_OUTPUT_TOKENS,
    });
    parsed = parseCompressed(
      raw,
      toSend.map((s) => s.id),
    );
  }

  const compressed = new Map(segments.map((s) => [s.id, parsed.compressed.get(s.id) ?? s.text]));
  return { compressed, omitted: parsed.omitted };
}

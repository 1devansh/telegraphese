// Orchestrates the segment-aligned pipeline (design §3) and emits one event per stage.

import { mapLimit } from "../concurrency";
import { LlmError, type LlmProvider } from "../llm";
import { join, split } from "../sentences";
import type { ErrorCode, ModelPrice, PipelineEvent, PipelineResult, SegmentResult, Stage } from "../types";
import { audit } from "./audit";
import { compress } from "./compress";
import { readBack } from "./readBack";
import { buildReceipt } from "./receipt";
import { applyFinalGuard, restore, type RestoreRow } from "./restore";

export type PipelineDeps = { llm: LlmProvider; model: string; price: ModelPrice | null };

const STAGE_NAMES: Record<Stage, string> = {
  split: "split",
  compress: "compress",
  readBack: "read-back",
  audit: "audit",
  restore: "token count",
  receipt: "token count",
};

/** Plain-language messages; never include provider details (R11.4). */
export function userMessage(stage: Stage, code: ErrorCode): string {
  const s = STAGE_NAMES[stage];
  switch (code) {
    case "refusal":
      return `The ${s} operator declined this message.`;
    case "max_tokens":
      return `The ${s} reply ran past the line limit. Try a shorter message.`;
    case "bad_output":
      return `The ${s} reply came back garbled.`;
    default:
      return `The wire to the model failed during ${s}. Try again in a moment.`;
  }
}

export class PipelineError extends Error {
  constructor(
    public readonly stage: Stage,
    public readonly code: ErrorCode,
  ) {
    super(userMessage(stage, code));
    this.name = "PipelineError";
  }
}

const COUNT_CONCURRENCY = 5;

export async function runPipeline(
  text: string,
  deps: PipelineDeps,
  onEvent: (e: PipelineEvent) => void = () => {},
): Promise<PipelineResult> {
  let stage: Stage = "split";
  try {
    // 1. Split (deterministic).
    const { segments, trailing } = split(text);
    onEvent({ type: "split", segments, trailing });

    // 2. Compress.
    stage = "compress";
    const { compressed, omitted } = await compress(deps.llm, segments);
    onEvent({ type: "compress", compressed: segments.map((s) => ({ id: s.id, compressed: compressed.get(s.id)! })) });

    // 3. Read-back: only compressed text, never the original.
    stage = "readBack";
    const toDecode = segments
      .filter((s) => s.kind !== "verbatim" && !omitted.has(s.id))
      .map((s) => ({ id: s.id, compressed: compressed.get(s.id)! }));
    const decoded = await readBack(deps.llm, toDecode);
    onEvent({ type: "readBack", decoded: toDecode.map(({ id }) => ({ id, decoded: decoded.get(id) ?? "" })) });

    // 4. Audit.
    stage = "audit";
    const verdicts = await audit(deps.llm, { segments, omitted, decoded });
    onEvent({ type: "audit", verdicts });

    // 5. Token counts for SAFE segments whose text changed, then restore.
    stage = "restore";
    const cache = new Map<string, number>();
    const countAll = async (texts: string[]) => {
      const todo = [...new Set(texts)].filter((t) => !cache.has(t));
      const counts = await mapLimit(todo, COUNT_CONCURRENCY, (t) => deps.llm.countTokens(t));
      todo.forEach((t, i) => cache.set(t, counts[i]));
    };
    const rows: RestoreRow[] = segments.map((s, i) => ({
      id: s.id,
      prefix: s.prefix,
      original: s.text,
      compressed: compressed.get(s.id)!,
      label: verdicts[i].label,
    }));
    const candidates = rows.filter((r) => r.label === "SAFE" && r.compressed !== r.original);
    await countAll(candidates.flatMap((r) => [r.original, r.compressed]));
    const restored = restore(rows, trailing, (t) => cache.get(t));

    // 6. Receipt: whole-text counts, final guard, maths.
    stage = "receipt";
    const compressedText = join(segments, trailing, (s) => compressed.get(s.id)!);
    await countAll([text, compressedText, restored.finalText]);
    const guarded = applyFinalGuard(restored, rows, text, {
      original: cache.get(text)!,
      final: cache.get(restored.finalText)!,
    });
    onEvent({ type: "restore", used: guarded.choices.map(({ id, used }) => ({ id, used })), finalText: guarded.finalText });

    const receipt = buildReceipt({
      model: deps.model,
      price: deps.price,
      tokens: { original: cache.get(text)!, compressed: cache.get(compressedText)!, final: cache.get(guarded.finalText)! },
      labels: verdicts.map((v) => v.label),
    });

    const results: SegmentResult[] = segments.map((s, i) => ({
      id: s.id,
      kind: s.kind,
      prefix: s.prefix,
      original: s.text,
      compressed: compressed.get(s.id)!,
      decoded: decoded.has(s.id) ? decoded.get(s.id)! : null,
      label: verdicts[i].label,
      reason: verdicts[i].reason,
      used: guarded.choices[i].used,
    }));

    const result: PipelineResult = {
      model: deps.model,
      segments: results,
      trailing,
      compressedText,
      finalText: guarded.finalText,
      finalGuardApplied: guarded.applied,
      receipt,
    };
    onEvent({ type: "result", result });
    return result;
  } catch (err) {
    if (err instanceof PipelineError) throw err;
    if (err instanceof LlmError) throw new PipelineError(stage, err.code);
    console.error(`[pipeline] unexpected error in ${stage}:`, err);
    throw new PipelineError(stage, "api_error");
  }
}

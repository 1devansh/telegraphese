// The last pipeline stages, shared by server runs and browser free runs: token counts, restore,
// final guard, receipt and result. No model provider imports, so browser code can use it.

import { mapLimit } from "../concurrency";
import { join } from "../sentences";
import type { Mode, ModelPrice, PipelineEvent, PipelineResult, Segment, SegmentResult, Stage, Verdict } from "../types";
import { fidelityLabelFor } from "./local";
import { buildReceipt } from "./receipt";
import { applyFinalGuard, restore, type RestoreRow } from "./restore";

export type TokenCounter = (text: string) => Promise<number>;

/** Who compressed a local-mode run. */
export type LocalCompressor = { compressor: "rules" | "model"; compressorModel?: string; compressorFallback?: boolean };

export type FinishInput = {
  text: string;
  mode: Mode;
  segments: Segment[];
  trailing: string;
  compressed: Map<number, string>;
  decoded: Map<number, string>;
  verdicts: Verdict[];
  local?: LocalCompressor;
  counter: TokenCounter;
  /** True when `counter` is a local estimate, not Claude's counter. */
  estimated: boolean;
  model: string;
  price: ModelPrice | null;
  /** Told which stage is running, so errors can name it. */
  onStage?: (stage: Stage) => void;
};

const COUNT_CONCURRENCY = 5;

export async function finishRun(input: FinishInput, onEvent: (e: PipelineEvent) => void): Promise<PipelineResult> {
  const { text, mode, segments, trailing, compressed, decoded, verdicts, local, counter, estimated } = input;

  // 5. Token counts for SAFE segments whose text changed, then restore.
  input.onStage?.("restore");
  const cache = new Map<string, number>();
  const countAll = async (texts: string[]) => {
    const todo = [...new Set(texts)].filter((t) => !cache.has(t));
    const counts = await mapLimit(todo, COUNT_CONCURRENCY, counter);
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
  input.onStage?.("receipt");
  const compressedText = join(segments, trailing, (s) => compressed.get(s.id)!);
  await countAll([text, compressedText, restored.finalText]);
  const guarded = applyFinalGuard(restored, rows, text, {
    original: cache.get(text)!,
    final: cache.get(restored.finalText)!,
  });
  onEvent({ type: "restore", used: guarded.choices.map(({ id, used }) => ({ id, used })), finalText: guarded.finalText });

  const labels = verdicts.map((v) => v.label);
  const receipt = buildReceipt({
    model: input.model,
    price: input.price,
    tokens: { original: cache.get(text)!, compressed: cache.get(compressedText)!, final: cache.get(guarded.finalText)! },
    labels,
    ...(mode === "claude"
      ? {}
      : {
          fidelityLabel: fidelityLabelFor(mode, labels.filter((l) => l === "SAFE").length, labels.length, local?.compressor),
          ...local,
          tokensEstimated: estimated,
        }),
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
    model: input.model,
    ...(mode === "claude" ? {} : { mode }),
    segments: results,
    trailing,
    compressedText,
    finalText: guarded.finalText,
    finalGuardApplied: guarded.applied,
    receipt,
  };
  onEvent({ type: "result", result });
  return result;
}

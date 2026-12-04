// Orchestrates the segment-aligned pipeline (design §3) and emits one event per stage.

import { mapLimit } from "../concurrency";
import { LlmError, type LlmProvider } from "../llm";
import { join, split } from "../sentences";
import { estimateTokens } from "../local/estimateTokens";
import { compressRules } from "../local/rulesCompressor";
import type { ErrorCode, Mode, ModelPrice, PipelineEvent, PipelineResult, Segment, SegmentResult, Stage, Verdict } from "../types";
import { audit } from "./audit";
import { compress } from "./compress";
import { readBack } from "./readBack";
import { buildReceipt } from "./receipt";
import { fidelityLabelFor, ruleVerdict } from "./local";
import { applyFinalGuard, restore, type RestoreRow } from "./restore";

export type TokenCounter = (text: string) => Promise<number>;

export type PipelineDeps = {
  /** Required for "claude" and "verified" runs. "free" runs make no model call. */
  llm?: LlmProvider;
  model: string;
  price: ModelPrice | null;
  /** Default "claude": Claude compresses, reads back and audits. */
  mode?: Mode;
  /** "free" runs only: token counter (Claude's countTokens when a key exists). Without one, tokens are estimated. */
  counter?: TokenCounter;
};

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

type Ctx = { stage: Stage };
type Checked = { compressed: Map<number, string>; decoded: Map<number, string>; verdicts: Verdict[] };

function needLlm(deps: PipelineDeps): LlmProvider {
  if (!deps.llm) throw new LlmError("api_error", "No model provider for this mode.");
  return deps.llm;
}

/** Claude compresses, reads back blind and audits: three model calls. */
async function claudeStages(llm: LlmProvider, segments: Segment[], ctx: Ctx, onEvent: (e: PipelineEvent) => void): Promise<Checked> {
  // 2. Compress.
  ctx.stage = "compress";
  const { compressed, omitted } = await compress(llm, segments);
  onEvent({ type: "compress", compressed: segments.map((s) => ({ id: s.id, compressed: compressed.get(s.id)! })) });

  // 3. Read-back: only compressed text, never the original.
  ctx.stage = "readBack";
  const toDecode = segments
    .filter((s) => s.kind !== "verbatim" && !omitted.has(s.id))
    .map((s) => ({ id: s.id, compressed: compressed.get(s.id)! }));
  const decoded = await readBack(llm, toDecode);
  onEvent({ type: "readBack", decoded: toDecode.map(({ id }) => ({ id, decoded: decoded.get(id) ?? "" })) });

  // 4. Audit.
  ctx.stage = "audit";
  const verdicts = await audit(llm, { segments, omitted, decoded });
  onEvent({ type: "audit", verdicts });
  return { compressed, decoded, verdicts };
}

/**
 * Local rules compress; the offline invariant check judges. In "verified" mode, segments that
 * changed and passed the check then go through Claude's read-back and audit (two calls);
 * failures stay LOST and are never sent.
 */
async function localStages(
  mode: "free" | "verified",
  llm: LlmProvider | undefined,
  segments: Segment[],
  ctx: Ctx,
  onEvent: (e: PipelineEvent) => void,
): Promise<Checked> {
  ctx.stage = "compress";
  const compressed = compressRules(segments);
  onEvent({ type: "compress", compressed: segments.map((s) => ({ id: s.id, compressed: compressed.get(s.id)! })) });

  const ruled = segments.map((s) => ruleVerdict(s, compressed.get(s.id)!));
  if (mode === "free") {
    ctx.stage = "audit";
    onEvent({ type: "audit", verdicts: ruled });
    return { compressed, decoded: new Map(), verdicts: ruled };
  }

  // Only changed segments that passed the rule check are worth a read-back.
  const fixed = new Map<number, Verdict>();
  segments.forEach((s, i) => {
    const v = ruled[i];
    if (s.kind === "verbatim" || v.label !== "SAFE" || compressed.get(s.id) === s.text) fixed.set(s.id, v);
  });
  const omitted = new Set([...fixed.keys()].filter((id) => segments.find((s) => s.id === id)!.kind !== "verbatim"));

  ctx.stage = "readBack";
  const model = needLlm({ llm, model: "", price: null });
  const toDecode = segments.filter((s) => !fixed.has(s.id)).map((s) => ({ id: s.id, compressed: compressed.get(s.id)! }));
  const decoded = await readBack(model, toDecode);
  onEvent({ type: "readBack", decoded: toDecode.map(({ id }) => ({ id, decoded: decoded.get(id) ?? "" })) });

  ctx.stage = "audit";
  const judged = await audit(model, { segments, omitted, decoded });
  const verdicts = judged.map((v) => fixed.get(v.id) ?? v);
  onEvent({ type: "audit", verdicts });
  return { compressed, decoded, verdicts };
}

export async function runPipeline(
  text: string,
  deps: PipelineDeps,
  onEvent: (e: PipelineEvent) => void = () => {},
): Promise<PipelineResult> {
  const mode: Mode = deps.mode ?? "claude";
  const ctx: Ctx = { stage: "split" };
  try {
    // 1. Split (deterministic).
    const { segments, trailing } = split(text);
    onEvent({ type: "split", segments, trailing });

    // 2-4. Compress, read back, audit.
    const { compressed, decoded, verdicts } =
      mode === "claude"
        ? await claudeStages(needLlm(deps), segments, ctx, onEvent)
        : await localStages(mode, deps.llm, segments, ctx, onEvent);

    const estimated = mode === "free" && !deps.counter;
    const counter: TokenCounter =
      mode === "free" ? (deps.counter ?? (async (t) => estimateTokens(t))) : (t) => needLlm(deps).countTokens(t);

    // 5. Token counts for SAFE segments whose text changed, then restore.
    ctx.stage = "restore";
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
    ctx.stage = "receipt";
    const compressedText = join(segments, trailing, (s) => compressed.get(s.id)!);
    await countAll([text, compressedText, restored.finalText]);
    const guarded = applyFinalGuard(restored, rows, text, {
      original: cache.get(text)!,
      final: cache.get(restored.finalText)!,
    });
    onEvent({ type: "restore", used: guarded.choices.map(({ id, used }) => ({ id, used })), finalText: guarded.finalText });

    const labels = verdicts.map((v) => v.label);
    const receipt = buildReceipt({
      model: deps.model,
      price: deps.price,
      tokens: { original: cache.get(text)!, compressed: cache.get(compressedText)!, final: cache.get(guarded.finalText)! },
      labels,
      ...(mode === "claude"
        ? {}
        : {
            fidelityLabel: fidelityLabelFor(mode, labels.filter((l) => l === "SAFE").length, labels.length),
            compressor: "rules" as const,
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
      model: deps.model,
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
  } catch (err) {
    if (err instanceof PipelineError) throw err;
    if (err instanceof LlmError) throw new PipelineError(ctx.stage, err.code);
    console.error(`[pipeline] unexpected error in ${ctx.stage}:`, err);
    throw new PipelineError(ctx.stage, "api_error");
  }
}
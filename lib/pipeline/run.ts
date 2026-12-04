// Orchestrates the segment-aligned pipeline (design §3) and emits one event per stage.

import { LlmError, type LlmProvider } from "../llm";
import { split } from "../sentences";
import { estimateTokens } from "../local/estimateTokens";
import { compressWithModel, type ModelCompressorFn } from "../local/modelCompressor";
import { compressRules } from "../local/rulesCompressor";
import type { ErrorCode, Mode, ModelPrice, PipelineEvent, PipelineResult, Segment, Stage, Verdict } from "../types";
import { audit } from "./audit";
import { compress } from "./compress";
import { finishRun, type LocalCompressor, type TokenCounter } from "./finish";
import { readBack } from "./readBack";
import { ruleVerdict } from "./local";

export type { TokenCounter } from "./finish";

export type PipelineDeps = {
  /** Required for "claude" and "verified" runs. "free" runs make no model call. */
  llm?: LlmProvider;
  model: string;
  price: ModelPrice | null;
  /** Default "claude": Claude compresses, reads back and audits. */
  mode?: Mode;
  /** "free" runs only: token counter (Claude's countTokens when a key exists). Without one, tokens are estimated. */
  counter?: TokenCounter;
  /** "free" and "verified" runs: the trained compressor service. Without it (or when it fails) the rules compress. */
  compressorUrl?: string | null;
  compressorRate?: number;
  compressorTimeoutMs?: number;
  /** Injected model compressor (tests); takes precedence over compressorUrl. */
  modelCompressor?: ModelCompressorFn;
  /**
   * "verified" runs only: text the trained model already compressed in the visitor's browser,
   * by segment id. Validated by the caller; takes precedence over every other compressor.
   */
  precompressed?: { compressed: Map<number, string>; model?: string };
};

const DEFAULT_RATE = 0.6;
const DEFAULT_TIMEOUT_MS = 45_000;

function modelCompressorFor(deps: PipelineDeps): ModelCompressorFn | null {
  if (deps.precompressed) {
    const { compressed, model } = deps.precompressed;
    return async () => ({ compressed, model: model ?? "" });
  }
  if (deps.modelCompressor) return deps.modelCompressor;
  const url = deps.compressorUrl;
  if (!url) return null;
  const opts = { rate: deps.compressorRate ?? DEFAULT_RATE, timeoutMs: deps.compressorTimeoutMs ?? DEFAULT_TIMEOUT_MS };
  return (segments) => compressWithModel(url, segments, opts);
}

/** The trained model when configured; the rules when it is not, or when it fails. */
async function localCompress(deps: PipelineDeps, segments: Segment[]): Promise<{ compressed: Map<number, string>; info: LocalCompressor }> {
  const model = modelCompressorFor(deps);
  if (!model) return { compressed: compressRules(segments), info: { compressor: "rules" } };
  try {
    const out = await model(segments);
    const compressed = new Map(segments.map((s) => [s.id, s.kind === "verbatim" ? s.text : (out.compressed.get(s.id) ?? s.text)]));
    return { compressed, info: { compressor: "model", ...(out.model ? { compressorModel: out.model } : {}) } };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[compressor] model unavailable, using rules: ${reason}`);
    return { compressed: compressRules(segments), info: { compressor: "rules", compressorFallback: true } };
  }
}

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

type Ctx = { stage: Stage };
type Checked = { compressed: Map<number, string>; decoded: Map<number, string>; verdicts: Verdict[]; local?: LocalCompressor };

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
 * The trained model (or the local rules) compress; the offline invariant check judges. In "verified" mode, segments that
 * changed and passed the check then go through Claude's read-back and audit (two calls);
 * failures stay LOST and are never sent.
 */
async function localStages(
  mode: "free" | "verified",
  deps: PipelineDeps,
  segments: Segment[],
  ctx: Ctx,
  onEvent: (e: PipelineEvent) => void,
): Promise<Checked> {
  ctx.stage = "compress";
  const { compressed, info: local } = await localCompress(deps, segments);
  onEvent({ type: "compress", compressed: segments.map((s) => ({ id: s.id, compressed: compressed.get(s.id)! })) });

  const ruled = segments.map((s) => ruleVerdict(s, compressed.get(s.id)!));
  if (mode === "free") {
    ctx.stage = "audit";
    onEvent({ type: "audit", verdicts: ruled });
    return { compressed, decoded: new Map(), verdicts: ruled, local };
  }

  // Only changed segments that passed the rule check are worth a read-back.
  const fixed = new Map<number, Verdict>();
  segments.forEach((s, i) => {
    const v = ruled[i];
    if (s.kind === "verbatim" || v.label !== "SAFE" || compressed.get(s.id) === s.text) fixed.set(s.id, v);
  });
  const omitted = new Set([...fixed.keys()].filter((id) => segments.find((s) => s.id === id)!.kind !== "verbatim"));

  ctx.stage = "readBack";
  const model = needLlm(deps);
  const toDecode = segments.filter((s) => !fixed.has(s.id)).map((s) => ({ id: s.id, compressed: compressed.get(s.id)! }));
  const decoded = await readBack(model, toDecode);
  onEvent({ type: "readBack", decoded: toDecode.map(({ id }) => ({ id, decoded: decoded.get(id) ?? "" })) });

  ctx.stage = "audit";
  const judged = await audit(model, { segments, omitted, decoded });
  const verdicts = judged.map((v) => fixed.get(v.id) ?? v);
  onEvent({ type: "audit", verdicts });
  return { compressed, decoded, verdicts, local };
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
    const { compressed, decoded, verdicts, local } =
      mode === "claude"
        ? await claudeStages(needLlm(deps), segments, ctx, onEvent)
        : await localStages(mode, deps, segments, ctx, onEvent);

    const estimated = mode === "free" && !deps.counter;
    const counter: TokenCounter =
      mode === "free" ? (deps.counter ?? (async (t) => estimateTokens(t))) : (t) => needLlm(deps).countTokens(t);

    // 5-6. Restore, receipt and result.
    return await finishRun(
      {
        text,
        mode,
        segments,
        trailing,
        compressed,
        decoded,
        verdicts,
        local,
        counter,
        estimated,
        model: deps.model,
        price: deps.price,
        onStage: (stage) => (ctx.stage = stage),
      },
      onEvent,
    );
  } catch (err) {
    if (err instanceof PipelineError) throw err;
    if (err instanceof LlmError) throw new PipelineError(ctx.stage, err.code);
    console.error(`[pipeline] unexpected error in ${ctx.stage}:`, err);
    throw new PipelineError(ctx.stage, "api_error");
  }
}
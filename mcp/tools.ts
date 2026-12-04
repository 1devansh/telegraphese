// MCP tool handlers (design §9, R7). Transport-free so they can be unit tested.

import type { Config } from "../lib/config";
import type { LlmProvider } from "../lib/llm";
import { PipelineError, runPipeline } from "../lib/pipeline/run";
import { priceFor } from "../lib/pricing";
import { compressorDeps, parseMode } from "../lib/telegraphHandler";
import type { Mode, PipelineResult, SampleFixture } from "../lib/types";
import { SAMPLES } from "../fixtures";

export const TOOLS = [
  {
    name: "compress",
    description:
      "Compress a prompt into telegraph style, read it back blind, audit each segment and restore anything that lost meaning. " +
      "Returns the final text (never longer than the input in tokens) followed by a receipt with real token counts.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "The prompt, system message or steering file to compress." } },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "verify",
    description:
      "Same pipeline as compress, but reports every segment's verdict (SAFE / RISKY / LOST) with the judge's reason, " +
      "then the final text and the receipt. Use it to check whether compressing a file is safe.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string", description: "The text to verify." } },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "samples",
    description:
      "Free and instant (no model call): without an id, lists the bundled sample prompts; with an id, returns that sample's " +
      "recorded verify run (every verdict, the final text and the receipt). Try it before spending a live compress or verify call.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "A sample id from the list, e.g. support-bot." } },
      additionalProperties: false,
    },
  },
] as const;

export const LIVE_TOOLS: readonly string[] = ["compress", "verify"];

const MODE_PROPERTY = {
  type: "string",
  enum: ["claude", "free", "verified"],
  default: "claude",
  description:
    "claude: Claude compresses, reads back and audits (3 model calls). " +
    "free: the trained keep/drop model compresses when this server has one configured (otherwise local rules), " +
    "and an offline rule check verifies (0 LLM calls). " +
    "verified: the same compressor and rule check, then Claude reads back and audits (2 LLM calls).",
} as const;

/** The tool list for this server. With local modes on, compress and verify take an optional `mode`. */
export function toolsFor(config: Pick<Config, "localModes">) {
  if (!config.localModes) return [...TOOLS];
  return TOOLS.map((t) =>
    LIVE_TOOLS.includes(t.name)
      ? { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, mode: MODE_PROPERTY } } }
      : t,
  );
}

const MODE_NOTES: Record<Mode, string> = {
  claude: "",
  free: "Mode: free (offline rule check, 0 LLM calls).",
  verified: "Mode: verified (rule check, then Claude read-back and audit, 2 LLM calls).",
};

export function compressorNote(r: PipelineResult): string | null {
  const rc = r.receipt;
  if (rc.compressor === "model") return `Compressor: Kiro-trained keep/drop model${rc.compressorModel ? ` (${rc.compressorModel})` : ""}.`;
  if (rc.compressor === "rules") return rc.compressorFallback ? "Compressor: local rules (trained model unavailable)." : "Compressor: local rules.";
  return null;
}

/** The `mode` a tool call asks for, validated against the server's flag; null when it is not allowed. */
export function requestedMode(args: unknown, config: Pick<Config, "localModes">): Mode | null {
  const parsed = parseMode((args as { mode?: unknown } | undefined)?.mode, config.localModes);
  return parsed.ok ? parsed.mode : null;
}

export type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const errorResult = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

export function receiptSummary(r: PipelineResult): string {
  const rc = r.receipt;
  const mode = r.mode ?? "claude";
  const tokens = rc.tokensEstimated ? "Tokens (estimated locally, about 4 characters per token)" : "Tokens";
  const lines = [
    ...(MODE_NOTES[mode] ? [MODE_NOTES[mode]] : []),
    ...(compressorNote(r) ? [compressorNote(r)!] : []),
    `${tokens}: ${rc.tokens.original} original -> ${rc.tokens.final} final (${rc.percentSaved}% saved; all-telegraphese would be ${rc.tokens.compressed}).`,
    rc.dollarsSavedPerCall !== null
      ? `Saved $${rc.dollarsSavedPerCall.toPrecision(3)} per call, $${rc.dollarsSavedPer1000!.toPrecision(3)} per 1,000 calls at ${rc.model} input price.`
      : `No price on file for ${rc.model}; dollar figures unavailable.`,
    `${rc.fidelityLabel} (SAFE ${rc.counts.SAFE}, RISKY ${rc.counts.RISKY}, LOST ${rc.counts.LOST}). RISKY and LOST segments are kept in the original words.`,
  ];
  if (r.finalGuardApplied) lines.push("The joined result counted more tokens than the input, so the input is returned unchanged.");
  return lines.join("\n");
}

export function verdictLines(r: PipelineResult): string {
  return r.segments
    .map((s) => `[${s.label}] #${s.id} (${s.used === "compressed" ? "sent compressed" : "kept original"}): ${s.reason}\n    ${s.original.replace(/\s+/g, " ").slice(0, 120)}`)
    .join("\n");
}

export async function callTool(
  name: string,
  args: unknown,
  deps: { config: Config; makeProvider: (model: string) => LlmProvider },
): Promise<ToolResult> {
  if (name === "samples") return samplesTool(args);
  if (name !== "compress" && name !== "verify") return errorResult(`Unknown tool: ${name}`);
  const text = (args as { text?: unknown } | undefined)?.text;
  if (typeof text !== "string" || text.trim() === "") return errorResult("Pass non-empty `text`.");
  const { config } = deps;
  if (text.length > config.maxInputChars) {
    return errorResult(`Text too long: the limit is ${config.maxInputChars} characters; this is ${text.length}.`);
  }
  const parsed = parseMode((args as { mode?: unknown }).mode, config.localModes);
  if (!parsed.ok) return errorResult(parsed.message);
  const mode = parsed.mode;
  // Free runs make no paid model call: no key needed (tokens are estimated without one).
  if (mode !== "free" && !config.hasApiKey) return errorResult("ANTHROPIC_API_KEY is not set for the Telegraphese MCP server.");

  try {
    const llm = config.hasApiKey ? deps.makeProvider(config.model) : undefined;
    const base = { llm, model: config.model, price: priceFor(config.model) };
    const result = await runPipeline(
      text,
      mode === "claude" ? base : { ...base, mode, ...compressorDeps(config), ...(mode === "free" && llm ? { counter: (t: string) => llm.countTokens(t) } : {}) },
    );
    const body =
      name === "compress"
        ? `${result.finalText}\n\n---\n${receiptSummary(result)}`
        : `${verdictLines(result)}\n\n--- Final text ---\n${result.finalText}\n\n--- Receipt ---\n${receiptSummary(result)}`;
    return { content: [{ type: "text", text: body }] };
  } catch (err) {
    return errorResult(err instanceof PipelineError ? err.message : "Telegraphese failed unexpectedly.");
  }
}

export function samplesTool(args: unknown, samples: SampleFixture[] = SAMPLES): ToolResult {
  const id = (args as { id?: unknown } | undefined)?.id;
  if (id === undefined || id === "") {
    const list = samples.map(
      (s) => `- ${s.id}: ${s.title}${s.recorded ? ` (recorded, ${s.recorded.result.receipt.percentSaved}% saved)` : " (not recorded)"}`,
    );
    return { content: [{ type: "text", text: `Bundled samples. Call samples { id } for a recorded run:\n${list.join("\n")}` }] };
  }
  const sample = samples.find((s) => s.id === id);
  if (!sample) return errorResult(`Unknown sample id: ${String(id)}. Call samples with no id to list them.`);
  if (!sample.recorded) return errorResult(`Sample ${sample.id} has no recorded run yet.`);
  const r = sample.recorded.result;
  const head = `Recorded run (not live) of "${sample.title}", made ${sample.recorded.at.slice(0, 10)} with ${sample.recorded.model}.`;
  return {
    content: [
      { type: "text", text: `${head}\n\n${verdictLines(r)}\n\n--- Final text ---\n${r.finalText}\n\n--- Receipt ---\n${receiptSummary(r)}` },
    ],
  };
}

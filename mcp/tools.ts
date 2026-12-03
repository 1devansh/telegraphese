// MCP tool handlers (design §9, R7). Transport-free so they can be unit tested.

import type { Config } from "../lib/config";
import type { LlmProvider } from "../lib/llm";
import { PipelineError, runPipeline } from "../lib/pipeline/run";
import { priceFor } from "../lib/pricing";
import type { PipelineResult } from "../lib/types";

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
] as const;

export type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const errorResult = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

export function receiptSummary(r: PipelineResult): string {
  const rc = r.receipt;
  const lines = [
    `Tokens: ${rc.tokens.original} original -> ${rc.tokens.final} final (${rc.percentSaved}% saved; all-telegraphese would be ${rc.tokens.compressed}).`,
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
  if (name !== "compress" && name !== "verify") return errorResult(`Unknown tool: ${name}`);
  const text = (args as { text?: unknown } | undefined)?.text;
  if (typeof text !== "string" || text.trim() === "") return errorResult("Pass non-empty `text`.");
  const { config } = deps;
  if (text.length > config.maxInputChars) {
    return errorResult(`Text too long: the limit is ${config.maxInputChars} characters; this is ${text.length}.`);
  }
  if (!config.hasApiKey) return errorResult("ANTHROPIC_API_KEY is not set for the Telegraphese MCP server.");

  try {
    const result = await runPipeline(text, { llm: deps.makeProvider(config.model), model: config.model, price: priceFor(config.model) });
    const body =
      name === "compress"
        ? `${result.finalText}\n\n---\n${receiptSummary(result)}`
        : `${verdictLines(result)}\n\n--- Final text ---\n${result.finalText}\n\n--- Receipt ---\n${receiptSummary(result)}`;
    return { content: [{ type: "text", text: body }] };
  } catch (err) {
    return errorResult(err instanceof PipelineError ? err.message : "Telegraphese failed unexpectedly.");
  }
}

// LLM provider (design §5). Server-only: never import from client components.
// Keep every model call behind LlmProvider so another provider (e.g. Bedrock) can be added later.

import Anthropic from "@anthropic-ai/sdk";
import type { ErrorCode } from "./types";

type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type CountParams = Anthropic.Messages.MessageCountTokensParams;

export type Effort = "low" | "medium";

export type JsonRequest = {
  stage: "compress" | "readBack" | "audit";
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort: Effort;
  maxTokens: number;
};

export interface LlmProvider {
  /** Returns the parsed JSON object from a structured-output response. Throws LlmError. */
  json(req: JsonRequest): Promise<unknown>;
  /** Exact input token count from Claude's counter. Throws LlmError. */
  countTokens(text: string): Promise<number>;
}

export class LlmError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** The slice of the SDK client we use; lets tests pass a stub. */
type ContentBlock = { type: string; text?: string };
export type AnthropicLike = {
  beta: { messages: { create(body: Record<string, unknown>): Promise<{ stop_reason: string | null; content: ContentBlock[] }> } };
  messages: { countTokens(body: Record<string, unknown>): Promise<{ input_tokens: number }> };
};

/** Text produced after the last server-side fallback hop (earlier text may be a partial refusal). */
export function finalText(content: ContentBlock[]): string {
  let start = 0;
  content.forEach((b, i) => {
    if (b.type === "fallback") start = i + 1;
  });
  return content
    .slice(start)
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
}

function describe(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `status ${err.status ?? "none"}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

export class AnthropicProvider implements LlmProvider {
  private readonly client: AnthropicLike;

  constructor(
    private readonly model: string,
    client?: AnthropicLike,
  ) {
    this.client = client ?? (new Anthropic({ timeout: 120_000, maxRetries: 2 }) as unknown as AnthropicLike);
  }

  async json(req: JsonRequest): Promise<unknown> {
    let res: Awaited<ReturnType<AnthropicLike["beta"]["messages"]["create"]>>;
    try {
      // Typed against the real SDK params so a wrong field name fails the type check.
      const body: CreateParams = {
        model: this.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        output_config: { effort: req.effort, format: { type: "json_schema", schema: req.schema } },
        betas: [FALLBACK_BETA],
        fallbacks: "default",
      };
      res = await this.client.beta.messages.create(body as unknown as Record<string, unknown>);
    } catch (err) {
      console.error(`[llm] ${req.stage} request failed: ${describe(err)}`);
      throw new LlmError("api_error", `The ${req.stage} call failed.`);
    }

    // R11.1: check stop_reason before reading content.
    if (res.stop_reason === "refusal") throw new LlmError("refusal", `The model declined the ${req.stage} step.`);
    if (res.stop_reason === "max_tokens") throw new LlmError("max_tokens", `The ${req.stage} output was too long.`);
    if (res.stop_reason !== "end_turn" && res.stop_reason !== "stop_sequence") {
      throw new LlmError("api_error", `The ${req.stage} call stopped unexpectedly (${res.stop_reason}).`);
    }

    const text = finalText(res.content);
    try {
      return JSON.parse(text);
    } catch {
      throw new LlmError("bad_output", `The ${req.stage} output was not valid JSON.`);
    }
  }

  async countTokens(text: string): Promise<number> {
    try {
      const body: CountParams = { model: this.model, messages: [{ role: "user", content: text }] };
      const r = await this.client.messages.countTokens(body as unknown as Record<string, unknown>);
      return r.input_tokens;
    } catch (err) {
      console.error(`[llm] countTokens failed: ${describe(err)}`);
      throw new LlmError("api_error", "Token counting failed.");
    }
  }
}

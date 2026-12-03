// Request handling for POST /api/telegraph (design §6). Kept out of the route file so it can
// be tested with injected dependencies.

import type { LlmProvider } from "./llm";
import { PipelineError, runPipeline, userMessage } from "./pipeline/run";
import { priceFor } from "./pricing";
import { clientIp, type RateLimiter } from "./rateLimit";
import type { Config } from "./config";
import type { PipelineEvent } from "./types";

export type HandlerDeps = {
  config: Config;
  limiter: RateLimiter;
  makeProvider: (model: string) => LlmProvider;
};

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function tooLongMessage(length: number, max: number): string {
  return `Telegram too long: the limit is ${max.toLocaleString("en-US")} characters; yours is ${length.toLocaleString("en-US")}.`;
}

export async function handleTelegraph(req: Request, deps: HandlerDeps): Promise<Response> {
  const { config } = deps;

  let text: unknown;
  try {
    text = ((await req.json()) as { text?: unknown })?.text;
  } catch {
    return json(400, { code: "bad_request", message: "Send JSON like {\"text\": \"...\"}." });
  }
  if (typeof text !== "string") return json(400, { code: "bad_request", message: "Send JSON like {\"text\": \"...\"}." });
  if (text.trim() === "") return json(400, { code: "empty", message: "The telegram blank is empty." });
  if (text.length > config.maxInputChars) {
    return json(400, { code: "too_long", message: tooLongMessage(text.length, config.maxInputChars) });
  }
  if (!config.hasApiKey) {
    return json(503, { code: "no_key", message: "Live wire down: no API key is configured on this server." });
  }
  const decision = deps.limiter.check(clientIp(req.headers));
  if (!decision.ok) {
    return json(
      429,
      {
        code: "rate_limited",
        retryAfterSeconds: decision.retryAfterSeconds,
        message: `The office is busy: live runs are limited per hour. Try again in ${Math.ceil(decision.retryAfterSeconds / 60)} min.`,
      },
      { "retry-after": String(decision.retryAfterSeconds) },
    );
  }

  const llm = deps.makeProvider(config.model);
  const input = text;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: PipelineEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        await runPipeline(input, { llm, model: config.model, price: priceFor(config.model) }, send);
      } catch (err) {
        const e = err instanceof PipelineError ? err : new PipelineError("split", "api_error");
        send({ type: "error", stage: e.stage, code: e.code, message: userMessage(e.stage, e.code) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}

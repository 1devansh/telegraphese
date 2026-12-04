// Request handling for POST /api/telegraph (design §6). Kept out of the route file so it can
// be tested with injected dependencies.

import type { LlmProvider } from "./llm";
import { PipelineError, runPipeline, userMessage } from "./pipeline/run";
import { priceFor } from "./pricing";
import { clientIp, type RateLimiter } from "./rateLimit";
import type { Config } from "./config";
import { split } from "./sentences";
import type { Mode, PipelineEvent } from "./types";

export type HandlerDeps = {
  config: Config;
  limiter: RateLimiter;
  /** Separate hourly limit for free (rules-only) runs, so they never use the paid quota. Falls back to limiter. */
  freeLimiter?: RateLimiter;
  makeProvider: (model: string) => LlmProvider;
};

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function tooLongMessage(length: number, max: number): string {
  return `Telegram too long: the limit is ${max.toLocaleString("en-US")} characters; yours is ${length.toLocaleString("en-US")}.`;
}

const MODES: readonly Mode[] = ["claude", "free", "verified"];
export const LOCAL_MODES_OFF = "Local modes are switched off on this server.";

/** Validates the optional `mode` field. Without local modes only "claude" (or no mode) is accepted. */
export function parseMode(value: unknown, localModes: boolean): { ok: true; mode: Mode } | { ok: false; message: string } {
  if (value === undefined || value === "claude") return { ok: true, mode: "claude" };
  if (!localModes) return { ok: false, message: LOCAL_MODES_OFF };
  if (typeof value === "string" && (MODES as readonly string[]).includes(value)) return { ok: true, mode: value as Mode };
  return { ok: false, message: `Unknown mode: use one of ${MODES.join(", ")}.` };
}

/** The trained compressor settings for free and verified runs. */
export function compressorDeps(config: Pick<Config, "compressorUrl" | "compressorRate" | "compressorTimeoutMs">) {
  return config.compressorUrl
    ? { compressorUrl: config.compressorUrl, compressorRate: config.compressorRate, compressorTimeoutMs: config.compressorTimeoutMs }
    : {};
}

export const PRECOMPRESSED_OFF = "Browser-compressed text is not accepted on this server.";
export const PRECOMPRESSED_MODE = "Browser-compressed text is only accepted in verified mode.";
export const PRECOMPRESSED_BAD = "The browser-compressed text does not match this message.";
/** Compressed text may run a little longer than the original (the restore step keeps whichever is shorter). */
export const PRECOMPRESSED_MAX_RATIO = 1.1;

/**
 * Validates the optional `compressed` field: browser-compressed text by segment id, for verified
 * runs only. The ids must be exactly the segment ids of `split(text)`, every value a string, and
 * the total length at most 1.1 times the input length.
 */
export function parsePrecompressed(
  value: unknown,
  text: string,
  mode: Mode,
  browserModel: string | null,
): { ok: true; compressed: Map<number, string> | null } | { ok: false; message: string } {
  if (value === undefined) return { ok: true, compressed: null };
  if (!browserModel) return { ok: false, message: PRECOMPRESSED_OFF };
  if (mode !== "verified") return { ok: false, message: PRECOMPRESSED_MODE };
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { ok: false, message: PRECOMPRESSED_BAD };
  const entries = Object.entries(value as Record<string, unknown>);
  const ids = split(text).segments.map((s) => String(s.id));
  const want = new Set(ids);
  if (entries.length !== want.size || entries.some(([k]) => !want.has(k))) return { ok: false, message: PRECOMPRESSED_BAD };
  let total = 0;
  const compressed = new Map<number, string>();
  for (const [k, v] of entries) {
    if (typeof v !== "string") return { ok: false, message: PRECOMPRESSED_BAD };
    total += v.length;
    compressed.set(Number(k), v);
  }
  if (total > text.length * PRECOMPRESSED_MAX_RATIO) return { ok: false, message: PRECOMPRESSED_BAD };
  return { ok: true, compressed };
}

export async function handleTelegraph(req: Request, deps: HandlerDeps): Promise<Response> {
  const { config } = deps;

  let text: unknown;
  let modeField: unknown;
  let compressedField: unknown;
  try {
    const body = (await req.json()) as { text?: unknown; mode?: unknown; compressed?: unknown } | null;
    text = body?.text;
    modeField = body?.mode;
    compressedField = body?.compressed;
  } catch {
    return json(400, { code: "bad_request", message: "Send JSON like {\"text\": \"...\"}." });
  }
  if (typeof text !== "string") return json(400, { code: "bad_request", message: "Send JSON like {\"text\": \"...\"}." });
  if (text.trim() === "") return json(400, { code: "empty", message: "The telegram blank is empty." });
  if (text.length > config.maxInputChars) {
    return json(400, { code: "too_long", message: tooLongMessage(text.length, config.maxInputChars) });
  }
  const parsed = parseMode(modeField, config.localModes);
  if (!parsed.ok) return json(400, { code: "bad_request", message: parsed.message });
  const mode = parsed.mode;
  const pre = parsePrecompressed(compressedField, text, mode, config.browserModel);
  if (!pre.ok) return json(400, { code: "bad_request", message: pre.message });
  const precompressed = pre.compressed ? { compressed: pre.compressed, model: config.browserModel ?? undefined } : undefined;
  // Free runs make no paid model call, so they need no key and have their own limiter.
  const free = mode === "free";
  if (!free && !config.hasApiKey) {
    return json(503, { code: "no_key", message: "Live wire down: no API key is configured on this server." });
  }
  const decision = (free ? (deps.freeLimiter ?? deps.limiter) : deps.limiter).check(clientIp(req.headers));
  if (!decision.ok) {
    const what = free ? "rules-only runs" : "live runs";
    return json(
      429,
      {
        code: "rate_limited",
        retryAfterSeconds: decision.retryAfterSeconds,
        message: `The office is busy: ${what} are limited per hour. Try again in ${Math.ceil(decision.retryAfterSeconds / 60)} min.`,
      },
      { "retry-after": String(decision.retryAfterSeconds) },
    );
  }

  // Free runs use Claude's (free) token counter when a key exists, else a local estimate.
  const llm = !free || config.hasApiKey ? deps.makeProvider(config.model) : undefined;
  const input = text;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: PipelineEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        const base = { llm, model: config.model, price: priceFor(config.model) };
        const pipelineDeps =
          mode === "claude"
            ? base
            : {
                ...base,
                mode,
                ...compressorDeps(config),
                ...(free && llm ? { counter: (t: string) => llm.countTokens(t) } : {}),
                ...(precompressed ? { precompressed } : {}),
              };
        await runPipeline(input, pipelineDeps, send);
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

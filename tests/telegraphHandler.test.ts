import { describe, expect, it } from "vitest";
import { getConfig } from "../lib/config";
import { LlmError } from "../lib/llm";
import { RateLimiter } from "../lib/rateLimit";
import { handleTelegraph, type HandlerDeps } from "../lib/telegraphHandler";
import type { PipelineEvent } from "../lib/types";
import { echo, FakeProvider } from "./helpers/fakeProvider";

function deps(over: Partial<HandlerDeps> & { env?: Record<string, string> } = {}): HandlerDeps & { calls: number } {
  const state = { calls: 0 };
  const d: HandlerDeps & { calls: number } = {
    config: getConfig({ ANTHROPIC_API_KEY: "sk-test", TELEGRAPHESE_MAX_INPUT_CHARS: "50", ...over.env }),
    limiter: over.limiter ?? new RateLimiter(2),
    makeProvider:
      over.makeProvider ??
      (() => {
        state.calls++;
        return new FakeProvider({ ...echo });
      }),
    get calls() {
      return state.calls;
    },
  };
  return d;
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x/api/telegraph", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function events(res: Response): Promise<PipelineEvent[]> {
  return (await res.text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

describe("POST /api/telegraph", () => {
  it("rejects bad, empty and too-long input with 400 before any model call", async () => {
    const d = deps();
    expect((await handleTelegraph(post("not json"), d)).status).toBe(400);
    expect((await handleTelegraph(post({ text: 5 }), d)).status).toBe(400);
    const empty = await handleTelegraph(post({ text: "   " }), d);
    expect(await empty.json()).toMatchObject({ code: "empty" });
    const long = await handleTelegraph(post({ text: "x".repeat(51) }), d);
    expect(long.status).toBe(400);
    expect(await long.json()).toEqual({
      code: "too_long",
      message: "Telegram too long: the limit is 50 characters; yours is 51.",
    });
    expect(d.calls).toBe(0);
  });

  it("returns 503 no_key without a key", async () => {
    const d = deps({ env: { ANTHROPIC_API_KEY: "" } });
    const res = await handleTelegraph(post({ text: "Hello there." }), d);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "no_key" });
  });

  it("returns 429 with Retry-After once the per-IP limit is hit; bad input does not use quota", async () => {
    const d = deps({ limiter: new RateLimiter(1) });
    await handleTelegraph(post({ text: "" }, { "x-forwarded-for": "9.9.9.9" }), d);
    expect((await handleTelegraph(post({ text: "Hi there." }, { "x-forwarded-for": "9.9.9.9" }), d)).status).toBe(200);
    const res = await handleTelegraph(post({ text: "Hi there." }, { "x-forwarded-for": "9.9.9.9" }), d);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await res.json()).toMatchObject({ code: "rate_limited" });
  });

  it("streams NDJSON events ending in a result", async () => {
    const res = await handleTelegraph(post({ text: "Please always run the tests." }), deps());
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const ev = await events(res);
    expect(ev.map((e) => e.type)).toEqual(["split", "compress", "readBack", "audit", "restore", "result"]);
  });

  it("streams a plain error event when a stage fails", async () => {
    const d = deps({
      makeProvider: () =>
        new FakeProvider({
          compress: () => {
            throw new LlmError("api_error", "status 500: secret body");
          },
        }),
    });
    const ev = await events(await handleTelegraph(post({ text: "Hello there." }), d));
    expect(ev.at(-1)).toEqual({
      type: "error",
      stage: "compress",
      code: "api_error",
      message: "The wire to the model failed during compress. Try again in a moment.",
    });
    expect(JSON.stringify(ev)).not.toContain("secret");
  });
});

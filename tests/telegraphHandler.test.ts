import { describe, expect, it } from "vitest";
import { getConfig } from "../lib/config";
import { LlmError } from "../lib/llm";
import { RateLimiter } from "../lib/rateLimit";
import { handleTelegraph, type HandlerDeps } from "../lib/telegraphHandler";
import { split } from "../lib/sentences";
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

  describe("local modes", () => {
    it("rejects any non-claude mode while the flag is off", async () => {
      const d = deps();
      for (const mode of ["free", "verified", "bogus"]) {
        const res = await handleTelegraph(post({ text: "Hello there.", mode }), d);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ code: "bad_request", message: "Local modes are switched off on this server." });
      }
      expect((await handleTelegraph(post({ text: "Hello there.", mode: "claude" }), d)).status).toBe(200);
      expect(d.calls).toBe(1);
    });

    it("rejects an unknown mode with the flag on", async () => {
      const res = await handleTelegraph(post({ text: "Hello there.", mode: "bogus" }), deps({ env: { TELEGRAPHESE_LOCAL_MODES: "on" } }));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "bad_request" });
    });

    it("runs free mode without a key, without a provider and on its own limiter", async () => {
      const limiter = new RateLimiter(1);
      const d = deps({ env: { TELEGRAPHESE_LOCAL_MODES: "on", ANTHROPIC_API_KEY: "" }, limiter });
      const free = { ...d, freeLimiter: new RateLimiter(5) };
      const ev = await events(await handleTelegraph(post({ text: "Please run the tests.", mode: "free" }), free));
      expect(ev.map((e) => e.type)).toEqual(["split", "compress", "audit", "restore", "result"]);
      const result = (ev.at(-1) as Extract<PipelineEvent, { type: "result" }>).result;
      expect(result).toMatchObject({ mode: "free", receipt: { compressor: "rules", tokensEstimated: true } });
      expect(free.calls).toBe(0);
      // The paid limiter was not touched; verified still needs a key.
      expect(limiter.check("unknown").ok).toBe(true);
      expect((await handleTelegraph(post({ text: "Hi there.", mode: "verified" }), free)).status).toBe(503);
    });

    it("uses Claude's token counter for free mode when a key is set", async () => {
      const llm = new FakeProvider({});
      const d = { ...deps({ env: { TELEGRAPHESE_LOCAL_MODES: "true" }, makeProvider: () => llm }), freeLimiter: new RateLimiter(5) };
      const ev = await events(await handleTelegraph(post({ text: "Please run the tests.", mode: "free" }), d));
      expect((ev.at(-1) as Extract<PipelineEvent, { type: "result" }>).result.receipt.tokensEstimated).toBe(false);
      expect(llm.requests).toHaveLength(0);
      expect(llm.counted.length).toBeGreaterThan(0);
    });

    it("rate-limits free mode separately", async () => {
      const d = { ...deps({ env: { TELEGRAPHESE_LOCAL_MODES: "1" } }), freeLimiter: new RateLimiter(1) };
      expect((await handleTelegraph(post({ text: "Hi there.", mode: "free" }), d)).status).toBe(200);
      const res = await handleTelegraph(post({ text: "Hi there.", mode: "free" }), d);
      expect(res.status).toBe(429);
      expect((await handleTelegraph(post({ text: "Hi there." }), d)).status).toBe(200);
    });
  });

  describe("browser-compressed text (verified mode)", () => {
    const MODEL_ID = "owner/keepdrop";
    const env = { TELEGRAPHESE_LOCAL_MODES: "on", TELEGRAPHESE_BROWSER_MODEL: MODEL_ID, TELEGRAPHESE_MAX_INPUT_CHARS: "500" };
    const text = "Please kindly run the tests. Then deploy the app.";
    const ids = split(text).segments.map((s) => s.id);

    it("uses a valid map as the compressed text and labels the receipt as the model", async () => {
      const llm = new FakeProvider({ ...echo });
      const d = deps({ env, makeProvider: () => llm });
      const compressed = Object.fromEntries(ids.map((id, i) => [String(id), i === 0 ? "Run the tests." : "Then deploy app."]));
      const ev = await events(await handleTelegraph(post({ text, mode: "verified", compressed }), d));
      expect(ev.map((e) => e.type)).toEqual(["split", "compress", "readBack", "audit", "restore", "result"]);
      const comp = ev.find((e) => e.type === "compress") as Extract<PipelineEvent, { type: "compress" }>;
      expect(comp.compressed.map((c) => c.compressed)).toEqual(["Run the tests.", "Then deploy app."]);
      const result = (ev.at(-1) as Extract<PipelineEvent, { type: "result" }>).result;
      expect(result.receipt).toMatchObject({ compressor: "model", compressorModel: MODEL_ID });
      // Claude read back and audited; it never compressed.
      expect(llm.requests.map((r) => r.stage)).toEqual(["readBack", "audit"]);
    });

    it("rejects maps with wrong ids, non-string values or too much text", async () => {
      const d = deps({ env });
      const bad = [
        Object.fromEntries(ids.map((id) => [String(id + 1), "x"])),
        Object.fromEntries(ids.slice(1).map((id) => [String(id), "x"])),
        { ...Object.fromEntries(ids.map((id) => [String(id), "x"])), "99": "x" },
        Object.fromEntries(ids.map((id) => [String(id), 5])),
        Object.fromEntries(ids.map((id) => [String(id), "y".repeat(text.length)])),
        ["x", "y"],
        "x",
      ];
      for (const compressed of bad) {
        const res = await handleTelegraph(post({ text, mode: "verified", compressed }), d);
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: "bad_request" });
      }
      expect(d.calls).toBe(0);
    });

    it("accepts a map only in verified mode and only when the browser model is on", async () => {
      const compressed = Object.fromEntries(ids.map((id) => [String(id), "x"]));
      const free = { ...deps({ env }), freeLimiter: new RateLimiter(5) };
      expect((await handleTelegraph(post({ text, mode: "free", compressed }), free)).status).toBe(400);
      expect((await handleTelegraph(post({ text, compressed }), deps({ env }))).status).toBe(400);
      const off = deps({ env: { TELEGRAPHESE_LOCAL_MODES: "on", TELEGRAPHESE_MAX_INPUT_CHARS: "500" } });
      expect((await handleTelegraph(post({ text, mode: "verified", compressed }), off)).status).toBe(400);
    });
  });
});
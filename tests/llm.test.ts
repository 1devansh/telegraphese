import { describe, expect, it, vi } from "vitest";
import { AnthropicProvider, FALLBACK_BETA, LlmError, type AnthropicLike } from "../lib/llm";

function stubClient(response: { stop_reason: string | null; content: { type: string; text?: string }[] } | Error) {
  const create = vi.fn(async (_body: Record<string, unknown>) => {
    if (response instanceof Error) throw response;
    return response;
  });
  const countTokens = vi.fn(async (_body: Record<string, unknown>) => ({ input_tokens: 42 }));
  return { client: { beta: { messages: { create } }, messages: { countTokens } } as AnthropicLike, create, countTokens };
}

const req = {
  stage: "compress" as const,
  system: "sys",
  user: "user",
  schema: { type: "object" },
  effort: "low" as const,
  maxTokens: 100,
};

describe("AnthropicProvider", () => {
  it("sends structured output, effort and server-side fallback; no thinking or prefill", async () => {
    const { client, create } = stubClient({ stop_reason: "end_turn", content: [{ type: "text", text: '{"ok":true}' }] });
    await expect(new AnthropicProvider("claude-opus-5-5", client).json(req)).resolves.toEqual({ ok: true });
    const body = create.mock.calls[0][0];
    expect(body).toMatchObject({
      model: "claude-opus-5-5",
      max_tokens: 100,
      output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object" } } },
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      messages: [{ role: "user", content: "user" }],
    });
    expect(body).not.toHaveProperty("thinking");
    expect((body.messages as unknown[]).length).toBe(1);
  });

  it("skips thinking blocks and reads text after the last fallback block", async () => {
    const { client } = stubClient({
      stop_reason: "end_turn",
      content: [
        { type: "thinking" },
        { type: "text", text: '{"partial":' },
        { type: "fallback" },
        { type: "thinking" },
        { type: "text", text: '{"a":1}' },
      ],
    });
    await expect(new AnthropicProvider("m", client).json(req)).resolves.toEqual({ a: 1 });
  });

  it.each([
    ["refusal", "refusal"],
    ["max_tokens", "max_tokens"],
    ["pause_turn", "api_error"],
  ])("maps stop_reason %s to %s", async (stop, code) => {
    const { client } = stubClient({ stop_reason: stop, content: [{ type: "text", text: "{}" }] });
    await expect(new AnthropicProvider("m", client).json(req)).rejects.toMatchObject({ code });
  });

  it("maps bad JSON to bad_output and SDK errors to api_error without leaking details", async () => {
    const bad = stubClient({ stop_reason: "end_turn", content: [{ type: "text", text: "not json" }] });
    await expect(new AnthropicProvider("m", bad.client).json(req)).rejects.toMatchObject({ code: "bad_output" });

    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = stubClient(new Error("secret provider body"));
    const err = (await new AnthropicProvider("m", failing.client).json(req).catch((e: unknown) => e)) as LlmError;
    expect(err).toBeInstanceOf(LlmError);
    expect(err.code).toBe("api_error");
    expect(err.message).not.toContain("secret");
  });

  it("counts tokens with messages.countTokens", async () => {
    const { client, countTokens } = stubClient({ stop_reason: "end_turn", content: [] });
    await expect(new AnthropicProvider("m", client).countTokens("hello")).resolves.toBe(42);
    expect(countTokens).toHaveBeenCalledWith({ model: "m", messages: [{ role: "user", content: "hello" }] });
  });
});

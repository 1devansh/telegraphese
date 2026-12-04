import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../lib/config";
import { LlmError } from "../lib/llm";
import { callTool, TOOLS, toolsFor } from "../mcp/tools";
import { echo, FakeProvider } from "./helpers/fakeProvider";

const config = getConfig({ ANTHROPIC_API_KEY: "sk-test", TELEGRAPHESE_MAX_INPUT_CHARS: "200" });
const deps = { config, makeProvider: () => new FakeProvider({ ...echo }) };
const text = "Please always run the full test suite before every single commit.";

describe("MCP tools", () => {
  it("lists compress and verify with JSON Schema inputs", () => {
    expect(TOOLS.map((t) => t.name)).toEqual(["compress", "verify", "samples"]);
    for (const t of TOOLS.filter((t) => t.name !== "samples")) expect(t.inputSchema).toMatchObject({ required: ["text"] });
  });

  it("compress returns final text then the receipt", async () => {
    const r = await callTool("compress", { text }, deps);
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toMatch(/\n---\nTokens: \d+ original -> \d+ final/);
    expect(r.content[0].text).toContain("LLM-judged:");
  });

  it("verify lists every segment with its label and reason", async () => {
    const r = await callTool("verify", { text: `${text} Never log keys.` }, deps);
    expect(r.content[0].text).toMatch(/^\[SAFE\] #1 /);
    expect(r.content[0].text).toContain("[SAFE] #2");
    expect(r.content[0].text).toContain("--- Final text ---");
  });

  it("returns MCP error results instead of throwing (R7.3)", async () => {
    expect((await callTool("compress", { text: "x".repeat(201) }, deps)).isError).toBe(true);
    expect((await callTool("compress", {}, deps)).isError).toBe(true);
    expect((await callTool("nope", { text }, deps)).isError).toBe(true);
    const noKey = await callTool("verify", { text }, { ...deps, config: getConfig({}) });
    expect(noKey).toMatchObject({ isError: true, content: [{ text: "ANTHROPIC_API_KEY is not set for the Telegraphese MCP server." }] });
    const failing = await callTool("compress", { text }, {
      config,
      makeProvider: () =>
        new FakeProvider({
          compress: () => {
            throw new LlmError("refusal", "raw");
          },
        }),
    });
    expect(failing).toMatchObject({ isError: true, content: [{ text: "The compress operator declined this message." }] });
  });

  it("offers `mode` only when local modes are on", () => {
    const off = toolsFor(getConfig({}));
    expect(off).toEqual([...TOOLS]);
    for (const t of off) expect(t.inputSchema.properties).not.toHaveProperty("mode");
    const on = toolsFor(getConfig({ TELEGRAPHESE_LOCAL_MODES: "on" }));
    expect(on.map((t) => t.name)).toEqual(["compress", "verify", "samples"]);
    for (const t of on.slice(0, 2)) expect(t.inputSchema.properties).toMatchObject({ mode: { enum: ["claude", "free", "verified"], default: "claude" } });
    expect(on[2].inputSchema.properties).not.toHaveProperty("mode");
  });

  it("rejects non-claude modes while the flag is off", async () => {
    const r = await callTool("compress", { text, mode: "free" }, deps);
    expect(r).toMatchObject({ isError: true, content: [{ text: "Local modes are switched off on this server." }] });
  });

  it("runs free mode without a key and says so in the receipt", async () => {
    const config = getConfig({ TELEGRAPHESE_LOCAL_MODES: "on" });
    let made = 0;
    const r = await callTool("verify", { text, mode: "free" }, { config, makeProvider: () => (made++, new FakeProvider({})) });
    expect(r.isError).toBeUndefined();
    expect(made).toBe(0);
    expect(r.content[0].text).toContain("Mode: free");
    expect(r.content[0].text).toContain("Tokens (estimated locally");
    expect(r.content[0].text).toContain("Rule-checked:");
    const verified = await callTool("verify", { text, mode: "verified" }, { config, makeProvider: () => new FakeProvider({}) });
    expect(verified).toMatchObject({ isError: true, content: [{ text: "ANTHROPIC_API_KEY is not set for the Telegraphese MCP server." }] });
  });

  it("names the compressor: the trained model when configured, rules when it fails", async () => {
    const config = getConfig({ TELEGRAPHESE_LOCAL_MODES: "on", TELEGRAPHESE_COMPRESSOR_URL: "https://compressor.test/" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { segments: { id: number; text: string }[] };
        return new Response(
          JSON.stringify({ model: "1DevanshBuilds/telegraphese-keepdrop", rate: 0.6, segments: body.segments.map((s) => ({ id: s.id, compressed: s.text })) }),
          { status: 200 },
        );
      }),
    );
    const r = await callTool("compress", { text, mode: "free" }, { config, makeProvider: () => new FakeProvider({}) });
    expect(r.content[0].text).toContain("Compressor: Kiro-trained keep/drop model (1DevanshBuilds/telegraphese-keepdrop).");
    expect(r.content[0].text).toContain("Model-compressed, rule-checked:");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const down = await callTool("compress", { text, mode: "free" }, { config, makeProvider: () => new FakeProvider({}) });
    expect(down.content[0].text).toContain("Compressor: local rules (trained model unavailable).");
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
import { describe, expect, it } from "vitest";
import { getConfig } from "../lib/config";
import { LlmError } from "../lib/llm";
import { callTool, TOOLS } from "../mcp/tools";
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
});

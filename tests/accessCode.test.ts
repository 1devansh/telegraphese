import { afterEach, describe, expect, it, vi } from "vitest";
import { codeFrom, codeMatches } from "../lib/accessCode";

const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { method: "POST", headers });

describe("MCP access code", () => {
  it("reads the code from ?code= or a Bearer token", () => {
    expect(codeFrom(req("http://x/api/mcp?code=wire-123"))).toBe("wire-123");
    expect(codeFrom(req("http://x/api/mcp", { authorization: "Bearer wire-123" }))).toBe("wire-123");
    expect(codeFrom(req("http://x/api/mcp"))).toBeNull();
  });

  it("is open without a configured code, and exact with one", () => {
    expect(codeMatches(null, null)).toBe(true);
    expect(codeMatches("wire-123", "wire-123")).toBe(true);
    expect(codeMatches("wire-123", "wire-12")).toBe(false);
    expect(codeMatches("wire-123", null)).toBe(false);
  });
});

describe("/api/mcp with an access code configured", () => {
  afterEach(() => {
    delete process.env.TELEGRAPHESE_MCP_ACCESS_CODE;
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const call = (url: string, name: string, args: Record<string, unknown>) =>
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-forwarded-for": "198.51.100.9" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
  const text = async (res: Response) => ((await res.json()) as { result: { content: { text: string }[] } }).result.content[0].text;

  it("refuses live tools without the code, keeps samples free, and lets the code through", async () => {
    process.env.TELEGRAPHESE_MCP_ACCESS_CODE = "wire-123";
    vi.stubEnv("ANTHROPIC_API_KEY", ""); // never make a real model call from tests
    vi.resetModules();
    const { POST } = await import("../app/api/mcp/route");

    expect(await text(await POST(call("http://x/api/mcp", "compress", { text: "Hi there." })))).toMatch(/need an access code/);
    expect(await text(await POST(call("http://x/api/mcp?code=nope", "verify", { text: "Hi there." })))).toMatch(/need an access code/);
    expect(await text(await POST(call("http://x/api/mcp", "samples", {})))).toContain("support-bot");
    // Past the gate: with no API key the tool itself answers.
    expect(await text(await POST(call("http://x/api/mcp?code=wire-123", "compress", { text: "Hi there." })))).toMatch(/ANTHROPIC_API_KEY is not set/);
  });

  it("lets free (rules-only) runs through without the code when local modes are on", async () => {
    process.env.TELEGRAPHESE_MCP_ACCESS_CODE = "wire-123";
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("TELEGRAPHESE_LOCAL_MODES", "on");
    vi.resetModules();
    const { POST } = await import("../app/api/mcp/route");

    const free = await text(await POST(call("http://x/api/mcp", "compress", { text: "Please run the tests.", mode: "free" })));
    expect(free).toContain("Mode: free");
    expect(await text(await POST(call("http://x/api/mcp", "compress", { text: "Hi there.", mode: "verified" })))).toMatch(/need an access code/);
  });
});
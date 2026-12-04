import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { describe, expect, it } from "vitest";
import { GET, POST } from "../app/api/mcp/route";
import { getConfig } from "../lib/config";
import { createMcpServer, type McpDeps } from "../mcp/createServer";
import { echo, FakeProvider } from "./helpers/fakeProvider";

const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

function rpc(method: string, params: Record<string, unknown> = {}, id = 1) {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { ...HEADERS, "x-forwarded-for": "203.0.113.7" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
}

const INIT = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } };

/** Same wiring as the route, with an injected provider and guard. */
async function call(deps: McpDeps, req: Request) {
  const server = createMcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  return (await res.json()) as { result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[] } };
}

describe("public MCP endpoint (/api/mcp)", () => {
  it("initializes and lists all three tools over Streamable HTTP", async () => {
    const init = await POST(rpc("initialize", INIT));
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({ result: { serverInfo: { name: "telegraphese" } } });

    const list = await POST(rpc("tools/list"));
    const body = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((t) => t.name)).toEqual(["compress", "verify", "samples"]);
  });

  it("serves the free samples tool without a model call", async () => {
    const res = await POST(rpc("tools/call", { name: "samples", arguments: {} }));
    const body = (await res.json()) as { result: { content: { text: string }[] } };
    expect(body.result.content[0].text).toContain("support-bot");

    const one = await POST(rpc("tools/call", { name: "samples", arguments: { id: "support-bot" } }));
    const text = ((await one.json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(text).toMatch(/^Recorded run \(not live\)/);
    expect(text).toContain("--- Receipt ---");
  });

  it("rejects GET with 405", async () => {
    expect(GET().status).toBe(405);
  });

  it("runs a live tool through the guard, and the guard can refuse it", async () => {
    const config = getConfig({ ANTHROPIC_API_KEY: "sk-test" });
    const makeProvider = () => new FakeProvider({ ...echo });
    const ok = await call({ config, makeProvider, beforeLiveCall: () => null }, rpc("tools/call", { name: "compress", arguments: { text: "Please always run the tests first." } }));
    expect(ok.result?.isError).toBeUndefined();
    expect(ok.result?.content?.[0].text).toContain("Tokens:");

    let guarded = 0;
    const refused = await call(
      { config, makeProvider, beforeLiveCall: () => (guarded++, { content: [{ type: "text", text: "busy" }], isError: true }) },
      rpc("tools/call", { name: "verify", arguments: { text: "x" } }),
    );
    expect(refused.result).toMatchObject({ isError: true, content: [{ text: "busy" }] });

    // The free tool never hits the guard.
    await call({ config, makeProvider, beforeLiveCall: () => (guarded++, null) }, rpc("tools/call", { name: "samples", arguments: {} }));
    expect(guarded).toBe(1);
  });
});

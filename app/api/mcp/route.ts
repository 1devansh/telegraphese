// Public MCP endpoint (Streamable HTTP, stateless): https://telegraphese.vercel.app/api/mcp
// Any MCP client can connect by URL. A fresh server and transport per request, so it runs on
// serverless functions. Live tools are rate-limited per IP and capped smaller than the web form;
// TELEGRAPHESE_MCP_LIVE=off turns them off while the free samples tool keeps working.

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getConfig } from "@/lib/config";
import { AnthropicProvider } from "@/lib/llm";
import { clientIp, RateLimiter } from "@/lib/rateLimit";
import { createMcpServer } from "@/mcp/createServer";
import type { ToolResult } from "@/mcp/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A live tool makes three sequential model calls: 30–90 s.
export const maxDuration = 300;

const base = getConfig();
const config = { ...base, maxInputChars: base.mcpMaxInputChars };
const limiter = new RateLimiter(config.mcpRateLimitPerHour);

const refuse = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

export async function POST(req: Request): Promise<Response> {
  const ip = clientIp(req.headers);
  const server = createMcpServer({
    config,
    makeProvider: (model) => new AnthropicProvider(model),
    beforeLiveCall: () => {
      if (!config.mcpLive) {
        return refuse("Live runs are switched off on this public endpoint. The samples tool still works: call it with no id to list them.");
      }
      const d = limiter.check(ip);
      if (!d.ok) {
        return refuse(
          `The office is busy: live runs are limited to ${config.mcpRateLimitPerHour} per hour. Try again in ${Math.ceil(d.retryAfterSeconds / 60)} min, or use the free samples tool.`,
        );
      }
      return null;
    },
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // JSON mode resolves after the response body is built, so closing here is safe.
    void server.close();
  }
}

const notAllowed = () =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. POST JSON-RPC to this URL." }, id: null }), {
    status: 405,
    headers: { "content-type": "application/json", allow: "POST" },
  });

export const GET = notAllowed;
export const DELETE = notAllowed;

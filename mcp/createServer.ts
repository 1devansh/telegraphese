// One MCP server definition for both transports: stdio (mcp/server.ts, `npm run mcp`) and the
// public Streamable HTTP endpoint (app/api/mcp/route.ts).

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Config } from "../lib/config";
import type { LlmProvider } from "../lib/llm";
import { callTool, LIVE_TOOLS, TOOLS, type ToolResult } from "./tools";

export type McpDeps = {
  config: Config;
  makeProvider: (model: string) => LlmProvider;
  /** Runs before a live (paid) tool call; return a result to refuse it (rate limit, kill switch). */
  beforeLiveCall?: () => ToolResult | null;
};

export function createMcpServer(deps: McpDeps): Server {
  const server = new Server({ name: "telegraphese", version: "0.2.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...TOOLS] }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (LIVE_TOOLS.includes(name)) {
      const refused = deps.beforeLiveCall?.();
      if (refused) return refused;
    }
    return callTool(name, args, deps);
  });
  return server;
}

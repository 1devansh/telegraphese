// One MCP server definition for both transports: stdio (mcp/server.ts, `npm run mcp`) and the
// public Streamable HTTP endpoint (app/api/mcp/route.ts).

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Config } from "../lib/config";
import type { LlmProvider } from "../lib/llm";
import type { Mode } from "../lib/types";
import { callTool, LIVE_TOOLS, requestedMode, toolsFor, type ToolResult } from "./tools";

export type McpDeps = {
  config: Config;
  makeProvider: (model: string) => LlmProvider;
  /**
   * Runs before a live tool call (compress or verify); return a result to refuse it (rate limit,
   * kill switch). mode is the requested mode, or null when the call asks for one that is not allowed.
   */
  beforeLiveCall?: (call: { name: string; mode: Mode | null }) => ToolResult | null;
};

export function createMcpServer(deps: McpDeps): Server {
  const server = new Server({ name: "telegraphese", version: "0.2.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolsFor(deps.config) }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (LIVE_TOOLS.includes(name)) {
      const refused = deps.beforeLiveCall?.({ name, mode: requestedMode(args, deps.config) });
      if (refused) return refused;
    }
    return callTool(name, args, deps);
  });
  return server;
}

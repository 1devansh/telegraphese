// Telegraphese MCP server over stdio (R7). Run: npm run mcp
// stdout carries the protocol, so all logging goes to stderr.

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { getConfig } from "../lib/config";
import { AnthropicProvider } from "../lib/llm";
import { loadEnv } from "../scripts/env";
import { callTool, TOOLS } from "./tools";

async function main() {
  loadEnv();
  const config = getConfig();
  // Keep provider logs off stdout.
  console.log = console.error;

  const server = new Server({ name: "telegraphese", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...TOOLS] }));
  server.setRequestHandler(CallToolRequestSchema, async (req) =>
    callTool(req.params.name, req.params.arguments, { config, makeProvider: (m) => new AnthropicProvider(m) }),
  );

  await server.connect(new StdioServerTransport());
  console.error(`telegraphese MCP ready (model ${config.model}${config.hasApiKey ? "" : ", NO API KEY"})`);
}

main().catch((err) => {
  console.error("telegraphese MCP failed to start:", err);
  process.exit(1);
});

// Telegraphese MCP server over stdio (R7). Run: npm run mcp
// stdout carries the protocol, so all logging goes to stderr.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { getConfig } from "../lib/config";
import { AnthropicProvider } from "../lib/llm";
import { loadEnv } from "../scripts/env";
import { createMcpServer } from "./createServer";

async function main() {
  loadEnv();
  const config = getConfig();
  // Keep provider logs off stdout.
  console.log = console.error;

  const server = createMcpServer({ config, makeProvider: (m) => new AnthropicProvider(m) });

  await server.connect(new StdioServerTransport());
  console.error(`telegraphese MCP ready (model ${config.model}${config.hasApiKey ? "" : ", NO API KEY"}${config.localModes ? ", local modes on" : ""}${config.localModes && config.compressorUrl ? ", trained compressor configured" : ""})`);
}

main().catch((err) => {
  console.error("telegraphese MCP failed to start:", err);
  process.exit(1);
});

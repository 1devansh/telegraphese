// Server-side configuration. Never import this from client components.

export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const DEFAULT_MAX_INPUT_CHARS = 12_000;
export const DEFAULT_RATE_LIMIT_PER_HOUR = 10;
/** The public MCP endpoint (/api/mcp) gets a smaller input cap and its own, tighter hourly limit. */
export const DEFAULT_MCP_MAX_INPUT_CHARS = 6_000;
export const DEFAULT_MCP_RATE_LIMIT_PER_HOUR = 5;
/** Rules-only (free) runs make no paid model call, so they get their own, looser hourly limit. */
export const DEFAULT_FREE_RATE_LIMIT_PER_HOUR = 120;

export type Config = {
  model: string;
  maxInputChars: number;
  rateLimitPerHour: number;
  hasApiKey: boolean;
  /** Public MCP endpoint: live tools on unless TELEGRAPHESE_MCP_LIVE=off (the free samples tool always works). */
  mcpLive: boolean;
  mcpMaxInputChars: number;
  mcpRateLimitPerHour: number;
  /** When set, live MCP tools need this code (?code= on the URL, or a Bearer token). Never sent to the browser. */
  mcpAccessCode: string | null;
  /** Local compressor modes ("free", "verified") on the site and MCP. Off unless TELEGRAPHESE_LOCAL_MODES is on/true/1. */
  localModes: boolean;
  /** Hourly per-IP limit for free (rules-only) runs on the site. */
  freeRateLimitPerHour: number;
};

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function getConfig(env: Record<string, string | undefined> = process.env): Config {
  const key = env.ANTHROPIC_API_KEY?.trim();
  return {
    model: env.TELEGRAPHESE_MODEL?.trim() || DEFAULT_MODEL,
    maxInputChars: positiveInt(env.TELEGRAPHESE_MAX_INPUT_CHARS, DEFAULT_MAX_INPUT_CHARS),
    rateLimitPerHour: positiveInt(env.TELEGRAPHESE_RATE_LIMIT_PER_HOUR, DEFAULT_RATE_LIMIT_PER_HOUR),
    hasApiKey: Boolean(key) && key !== "your-key-here",
    mcpLive: env.TELEGRAPHESE_MCP_LIVE?.trim().toLowerCase() !== "off",
    mcpMaxInputChars: positiveInt(env.TELEGRAPHESE_MCP_MAX_INPUT_CHARS, DEFAULT_MCP_MAX_INPUT_CHARS),
    mcpRateLimitPerHour: positiveInt(env.TELEGRAPHESE_MCP_RATE_LIMIT_PER_HOUR, DEFAULT_MCP_RATE_LIMIT_PER_HOUR),
    mcpAccessCode: env.TELEGRAPHESE_MCP_ACCESS_CODE?.trim() || null,
    localModes: ["on", "true", "1"].includes(env.TELEGRAPHESE_LOCAL_MODES?.trim().toLowerCase() ?? ""),
    freeRateLimitPerHour: positiveInt(env.TELEGRAPHESE_FREE_RATE_LIMIT_PER_HOUR, DEFAULT_FREE_RATE_LIMIT_PER_HOUR),
  };
}

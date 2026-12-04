// Server-side configuration. Never import this from client components.

export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const DEFAULT_MAX_INPUT_CHARS = 12_000;
export const DEFAULT_RATE_LIMIT_PER_HOUR = 10;
/** The public MCP endpoint (/api/mcp) gets a smaller input cap and its own, tighter hourly limit. */
export const DEFAULT_MCP_MAX_INPUT_CHARS = 6_000;
export const DEFAULT_MCP_RATE_LIMIT_PER_HOUR = 5;
/** Rules-only (free) runs make no paid model call, so they get their own, looser hourly limit. */
export const DEFAULT_FREE_RATE_LIMIT_PER_HOUR = 120;
/** Share of words the trained compressor keeps, and its allowed range. */
export const DEFAULT_COMPRESSOR_RATE = 0.6;
export const MIN_COMPRESSOR_RATE = 0.3;
export const MAX_COMPRESSOR_RATE = 0.95;
/** Free Hugging Face Spaces can take about 30 s to wake. */
export const DEFAULT_COMPRESSOR_TIMEOUT_MS = 45_000;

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
  /** Base URL of the trained compressor service (no trailing slash). When set, free and verified runs use it. */
  compressorUrl: string | null;
  /** Share of words the trained compressor keeps, in [0.3, 0.95]. */
  compressorRate: number;
  compressorTimeoutMs: number;
  /**
   * Hugging Face model id of the trained compressor that runs in the visitor's browser. When set
   * (and local modes are on), free runs need no server call and verified runs compress in the browser.
   */
  browserModel: string | null;
};

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function compressorUrl(value: string | undefined): string | null {
  const url = value?.trim().replace(/\/+$/, "");
  return url ? url : null;
}

/** A Hub model id like "owner/name"; anything else turns the browser model off. */
function browserModel(value: string | undefined): string | null {
  const id = value?.trim();
  return id && /^[\w.-]+\/[\w.-]+$/.test(id) ? id : null;
}

function compressorRate(value: string | undefined): number {
  const n = value === undefined || value.trim() === "" ? NaN : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_COMPRESSOR_RATE;
  return Math.min(MAX_COMPRESSOR_RATE, Math.max(MIN_COMPRESSOR_RATE, n));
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
    compressorUrl: compressorUrl(env.TELEGRAPHESE_COMPRESSOR_URL),
    compressorRate: compressorRate(env.TELEGRAPHESE_COMPRESSOR_RATE),
    compressorTimeoutMs: positiveInt(env.TELEGRAPHESE_COMPRESSOR_TIMEOUT_MS, DEFAULT_COMPRESSOR_TIMEOUT_MS),
    browserModel: browserModel(env.TELEGRAPHESE_BROWSER_MODEL),
  };
}

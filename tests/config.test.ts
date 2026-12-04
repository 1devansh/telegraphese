import { describe, expect, it } from "vitest";
import { getConfig } from "../lib/config";
import { priceFor } from "../lib/pricing";

describe("config", () => {
  it("uses defaults when env is empty", () => {
    expect(getConfig({})).toEqual({
      model: "claude-sonnet-5-5",
      maxInputChars: 12000,
      rateLimitPerHour: 10,
      hasApiKey: false,
      mcpLive: true,
      mcpMaxInputChars: 6000,
      mcpRateLimitPerHour: 5,
      mcpAccessCode: null,
      localModes: false,
      freeRateLimitPerHour: 120,
    });
    expect(getConfig({ TELEGRAPHESE_MCP_LIVE: "OFF" }).mcpLive).toBe(false);
    for (const on of ["on", "TRUE", "1"]) expect(getConfig({ TELEGRAPHESE_LOCAL_MODES: on }).localModes).toBe(true);
    expect(getConfig({ TELEGRAPHESE_LOCAL_MODES: "yes" }).localModes).toBe(false);
    expect(getConfig({ TELEGRAPHESE_FREE_RATE_LIMIT_PER_HOUR: "7" }).freeRateLimitPerHour).toBe(7);
  });

  it("reads overrides and ignores invalid numbers and the placeholder key", () => {
    const c = getConfig({
      TELEGRAPHESE_MODEL: "other-model",
      TELEGRAPHESE_MAX_INPUT_CHARS: "abc",
      TELEGRAPHESE_RATE_LIMIT_PER_HOUR: "3",
      ANTHROPIC_API_KEY: "your-key-here",
    });
    expect(c).toMatchObject({ model: "other-model", maxInputChars: 12000, rateLimitPerHour: 3, hasApiKey: false });
    expect(getConfig({ ANTHROPIC_API_KEY: "sk-ant-x" }).hasApiKey).toBe(true);
  });
});

describe("pricing", () => {
  it("knows the default model and returns null for unknown ones", () => {
    expect(priceFor("claude-sonnet-5-5")).toEqual({ inputPerMTok: 2, outputPerMTok: 10 });
    expect(priceFor("claude-opus-5-5")).toEqual({ inputPerMTok: 4, outputPerMTok: 20 });
    expect(priceFor("nope")).toBeNull();
  });
});

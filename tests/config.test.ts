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
      compressorUrl: null,
      compressorRate: 0.6,
      compressorTimeoutMs: 45000,
      browserModel: null,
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

describe("compressor config", () => {
  it("trims the URL, strips trailing slashes and treats blank as unset", () => {
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_URL: "  https://x.hf.space/  " }).compressorUrl).toBe("https://x.hf.space");
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_URL: "https://x.hf.space" }).compressorUrl).toBe("https://x.hf.space");
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_URL: "   " }).compressorUrl).toBeNull();
  });

  it("clamps the rate to [0.3, 0.95] and ignores non-numbers", () => {
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_RATE: "0.7" }).compressorRate).toBe(0.7);
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_RATE: "0.1" }).compressorRate).toBe(0.3);
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_RATE: "2" }).compressorRate).toBe(0.95);
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_RATE: "abc" }).compressorRate).toBe(0.6);
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_RATE: "" }).compressorRate).toBe(0.6);
  });

  it("reads the timeout and falls back on invalid values", () => {
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_TIMEOUT_MS: "5000" }).compressorTimeoutMs).toBe(5000);
    expect(getConfig({ TELEGRAPHESE_COMPRESSOR_TIMEOUT_MS: "-1" }).compressorTimeoutMs).toBe(45000);
  });

  it("reads the browser model id and turns it off when blank or malformed", () => {
    expect(getConfig({ TELEGRAPHESE_BROWSER_MODEL: "  owner/model-name  " }).browserModel).toBe("owner/model-name");
    expect(getConfig({ TELEGRAPHESE_BROWSER_MODEL: "" }).browserModel).toBeNull();
    expect(getConfig({ TELEGRAPHESE_BROWSER_MODEL: "https://example.com/x" }).browserModel).toBeNull();
  });
});

describe("pricing", () => {
  it("knows the default model and returns null for unknown ones", () => {
    expect(priceFor("claude-sonnet-5-5")).toEqual({ inputPerMTok: 2, outputPerMTok: 10 });
    expect(priceFor("claude-opus-5-5")).toEqual({ inputPerMTok: 4, outputPerMTok: 20 });
    expect(priceFor("nope")).toBeNull();
  });
});

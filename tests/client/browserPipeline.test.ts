import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLine, precompress, runBrowserFree } from "../../lib/client/browserPipeline";
import type { PipelineEvent, Segment } from "../../lib/types";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Fake compressor: drops "please" and "kindly". */
const fakeCompress = async (segments: Segment[]) =>
  new Map(segments.map((s) => [s.id, s.text.replace(/\b(?:please|kindly)\s+/gi, "")]));

describe("runBrowserFree", () => {
  it("emits split, compress, audit, restore and result without any fetch", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("no network in this test")));
    vi.stubGlobal("fetch", fetchSpy);
    const events: PipelineEvent[] = [];
    const text = "Please kindly run the tests before you merge. Do not push to main.\n\n```\nnpm test\n```\n";
    const result = await runBrowserFree(text, { compress: fakeCompress, compressorModel: "owner/keepdrop", model: "claude-opus-5-5" }, (e) => events.push(e));

    expect(events.map((e) => e.type)).toEqual(["split", "compress", "audit", "restore", "result"]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.mode).toBe("free");
    expect(result.receipt).toMatchObject({
      compressor: "model",
      compressorModel: "owner/keepdrop",
      tokensEstimated: true,
    });
    expect(result.receipt.fidelityLabel).toMatch(/^Model-compressed, rule-checked/);
    expect(result.receipt.tokens.final).toBeLessThanOrEqual(result.receipt.tokens.original);
    expect(result.finalText).toContain("```\nnpm test\n```");
    expect(result.finalText).not.toMatch(/kindly/i);
  });

  it("propagates compressor errors so the office can fall back to the server", async () => {
    await expect(
      runBrowserFree("Hello there.", { compress: () => Promise.reject(new Error("no wasm")), compressorModel: "m", model: "claude-opus-5-5" }),
    ).rejects.toThrow("no wasm");
  });
});

describe("precompress", () => {
  it("returns compressed text for every segment id, verbatim segments unchanged", async () => {
    const text = "Please run it.\n\n```\ncode\n```\n";
    const out = await precompress(text, fakeCompress);
    expect(Object.values(out)).toContain("run it.");
    expect(Object.values(out).some((v) => v.includes("code"))).toBe(true);
  });
});

describe("loadLine", () => {
  it("names the one-time download and shows megabytes once known", () => {
    expect(loadLine({ loaded: 0, total: 0 })).toBe("Loading the compression model (about 65 MB, once; then cached).");
    expect(loadLine({ loaded: 12_000_000, total: 65_000_000 })).toMatch(/: 12 of 65 MB\.$/);
  });
});
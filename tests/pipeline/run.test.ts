import { describe, expect, it } from "vitest";
import { LlmError } from "../../lib/llm";
import { PipelineError, runPipeline } from "../../lib/pipeline/run";
import { priceFor } from "../../lib/pricing";
import type { PipelineEvent } from "../../lib/types";
import mini from "../fixtures/mini-recording.json";
import { echo, FakeProvider } from "../helpers/fakeProvider";
import { ReplayProvider, type Recording } from "../helpers/replayProvider";

const deps = (llm: FakeProvider | ReplayProvider) => ({ llm, model: "claude-opus-5-5", price: priceFor("claude-opus-5-5") });

describe("runPipeline end to end (synthetic recording, no network)", () => {
  it("runs every stage in order and restores what the audit flagged", async () => {
    const rec = mini as Recording;
    const llm = new ReplayProvider(rec);
    const events: PipelineEvent[] = [];
    const result = await runPipeline(rec.text, deps(llm), (e) => events.push(e));

    expect(events.map((e) => e.type)).toEqual(["split", "compress", "readBack", "audit", "restore", "result"]);
    expect(llm.requests.map((r) => r.stage)).toEqual(["compress", "readBack", "audit"]);

    // Read-back never sees original wording that the compressor dropped.
    expect(llm.requests[1].user).not.toContain("helpful");
    expect(llm.requests[1].user).not.toContain("allowed");

    const byId = Object.fromEntries(result.segments.map((s) => [s.id, s]));
    expect(byId[2]).toMatchObject({ label: "SAFE", used: "compressed" });
    expect(byId[4]).toMatchObject({ label: "SAFE", used: "compressed" });
    expect(byId[5]).toMatchObject({ label: "RISKY", used: "original", original: "Refunds are allowed within 30 days." });
    expect(byId[6]).toMatchObject({ label: "RISKY", used: "original", decoded: null }); // omitted by the compressor
    expect(byId[7]).toMatchObject({ kind: "verbatim", label: "SAFE", used: "original", decoded: null });

    expect(result.finalText).toContain("- Refunds are allowed within 30 days.");
    expect(result.finalText).toContain('```json\n{"tone": "friendly"}\n```');
    expect(result.finalText.startsWith("# ")).toBe(true);
    expect(result.receipt.tokens.final).toBeLessThanOrEqual(result.receipt.tokens.original);
    expect(result.receipt.counts).toEqual({ SAFE: 5, RISKY: 2, LOST: 0 });
    expect(result.receipt.fidelityLabel).toBe("LLM-judged: 5 of 7 segments SAFE");
    expect(result.receipt.dollarsSavedPerCall).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result); // plain JSON, storable as a fixture
  });
});

describe("runPipeline", () => {
  it("counts tokens only for SAFE segments whose text changed, plus the three whole texts", async () => {
    const llm = new FakeProvider({ ...echo });
    const text = "Alpha beta gamma delta. Epsilon zeta eta theta.";
    await runPipeline(text, deps(llm));
    const originals = ["Alpha beta gamma delta.", "Epsilon zeta eta theta."];
    for (const o of originals) expect(llm.counted).toContain(o);
    expect(llm.counted).toContain(text);
    expect(new Set(llm.counted).size).toBe(llm.counted.length); // cached, no duplicates
  });

  it("applies the final guard when the joined text counts more than the original", async () => {
    // Each compressed segment is cheaper than its original, but the joined result is dearer.
    const text = "Alpha beta gamma delta. Epsilon zeta eta theta.";
    const counts: Record<string, number> = {
      [text]: 100,
      "Alpha beta gamma delta.": 50,
      "Epsilon zeta eta theta.": 50,
      "ALPHA BETA G": 10,
      "EPSILON ZETA": 10,
      "ALPHA BETA G EPSILON ZETA": 120,
    };
    const llm = new FakeProvider({ ...echo }, (t) => {
      if (!(t in counts)) throw new Error(`unexpected count request: ${t}`);
      return counts[t];
    });
    const r = await runPipeline(text, deps(llm));
    expect(r.finalText).toBe(text);
    expect(r.finalGuardApplied).toBe(true);
    expect(r.segments.every((s) => s.used === "original")).toBe(true);
  });

  it("turns a compress refusal into a PipelineError naming the stage", async () => {
    const llm = new FakeProvider({
      compress: () => {
        throw new LlmError("refusal", "raw provider text");
      },
    });
    const err = (await runPipeline("Hello there.", deps(llm)).catch((e: unknown) => e)) as PipelineError;
    expect(err).toBeInstanceOf(PipelineError);
    expect(err).toMatchObject({ stage: "compress", code: "refusal" });
    expect(err.message).toBe("The compress operator declined this message.");
  });

  it("makes no model calls for code-only input", async () => {
    const llm = new FakeProvider({});
    const r = await runPipeline("```\nonly code\n```", deps(llm));
    expect(llm.requests).toHaveLength(0);
    expect(r.finalText).toBe("```\nonly code\n```");
    expect(r.receipt.counts.SAFE).toBe(1);
  });
});

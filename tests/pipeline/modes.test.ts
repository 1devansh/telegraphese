import { describe, expect, it } from "vitest";
import { estimateTokens } from "../../lib/local/estimateTokens";
import { RULE_REASONS } from "../../lib/pipeline/local";
import { runPipeline } from "../../lib/pipeline/run";
import { priceFor } from "../../lib/pricing";
import type { PipelineEvent } from "../../lib/types";
import { echo, FakeProvider } from "../helpers/fakeProvider";

const MODEL = "claude-sonnet-5-5";
const base = { model: MODEL, price: priceFor(MODEL) };

// Segment 1 only loses filler; segment 2 is unchanged; segment 3 is code.
const TEXT = "Please always run the full test suite before every commit.\n\nKeep it short.\n\n```\nrun()\n```";

describe("free mode", () => {
  it("makes no model calls, emits no readBack event and labels with the rule check", async () => {
    const llm = new FakeProvider({});
    const events: PipelineEvent[] = [];
    const r = await runPipeline(TEXT, { ...base, llm, mode: "free" }, (e) => events.push(e));

    expect(llm.requests).toHaveLength(0);
    expect(llm.counted).toHaveLength(0); // no counter given: local estimate
    expect(events.map((e) => e.type)).toEqual(["split", "compress", "audit", "restore", "result"]);
    expect(r.mode).toBe("free");
    expect(r.segments.map((s) => [s.label, s.reason])).toEqual([
      ["SAFE", RULE_REASONS.pass],
      ["SAFE", RULE_REASONS.unchanged],
      ["SAFE", "Kept verbatim (code or markup)"],
    ]);
    expect(r.segments[0]).toMatchObject({ compressed: "Always run full test suite before every commit.", used: "compressed", decoded: null });
    expect(r.receipt).toMatchObject({
      compressor: "rules",
      tokensEstimated: true,
      fidelityLabel: "Rule-checked: 3 of 3 segments kept every must-never-change item",
    });
    expect(r.receipt.tokens.original).toBe(estimateTokens(TEXT));
    expect(r.receipt.tokens.final).toBeLessThan(r.receipt.tokens.original);
  });

  it("works without any provider and uses a given counter", async () => {
    const counted: string[] = [];
    const r = await runPipeline(TEXT, { ...base, mode: "free", counter: async (t) => (counted.push(t), t.length) });
    expect(counted).toContain(TEXT);
    expect(r.receipt.tokensEstimated).toBe(false);
    expect(r.receipt.tokens.original).toBe(TEXT.length);
  });

  it("marks an invariant failure LOST and keeps the original", async () => {
    // The filler rule drops "really" in any case, but mid-sentence "Really" is part of a name.
    const lossy = "Ask for Really Big Corp approval.";
    const r2 = await runPipeline(lossy, { ...base, mode: "free" });
    expect(r2.segments[0]).toMatchObject({ label: "LOST", used: "original" });
    expect(r2.segments[0].reason).toBe("Rule check: lost Really");
    expect(r2.finalText).toBe(lossy);
    expect(r2.receipt.counts.LOST).toBe(1);
  });
});

describe("verified mode", () => {
  it("makes exactly two model calls and never sends rule-check failures to read-back", async () => {
    const llm = new FakeProvider({ ...echo });
    const text = "Please always run the full test suite. Ask for Really Big Corp approval. Keep it short.";
    const events: PipelineEvent[] = [];
    const r = await runPipeline(text, { ...base, llm, mode: "verified" }, (e) => events.push(e));

    expect(llm.requests.map((q) => q.stage)).toEqual(["readBack", "audit"]);
    const sent = JSON.parse(llm.requests[0].user) as { id: number; text: string }[];
    expect(sent).toEqual([{ id: 1, text: "Always run full test suite." }]);
    expect(JSON.parse(llm.requests[1].user).map((t: { id: number }) => t.id)).toEqual([1]);
    expect(events.map((e) => e.type)).toEqual(["split", "compress", "readBack", "audit", "restore", "result"]);

    expect(r.segments.map((s) => s.label)).toEqual(["SAFE", "LOST", "SAFE"]);
    expect(r.segments[1]).toMatchObject({ used: "original", decoded: null, reason: "Rule check: lost Really" });
    expect(r.segments[2]).toMatchObject({ reason: RULE_REASONS.unchanged, decoded: null });
    expect(r.receipt).toMatchObject({ compressor: "rules", tokensEstimated: false, fidelityLabel: "Rule-checked, then LLM-judged: 2 of 3 segments SAFE" });
    expect(llm.counted).toContain(text); // Claude's counter, as in claude mode
  });
});

describe("claude mode", () => {
  it("is the default and unchanged: three calls, no mode or rules fields", async () => {
    const llm = new FakeProvider({ ...echo });
    const text = "Please always run the full test suite before every single commit.";
    const implicit = await runPipeline(text, { ...base, llm });
    const explicit = await runPipeline(text, { ...base, llm: new FakeProvider({ ...echo }), mode: "claude" });
    expect(llm.requests.map((q) => q.stage)).toEqual(["compress", "readBack", "audit"]);
    expect(explicit).toEqual(implicit);
    expect(implicit).not.toHaveProperty("mode");
    expect(implicit.receipt).not.toHaveProperty("compressor");
    expect(implicit.receipt).not.toHaveProperty("tokensEstimated");
    expect(implicit.receipt.fidelityLabel).toBe("LLM-judged: 1 of 1 segments SAFE");
  });
});

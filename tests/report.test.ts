import { describe, expect, it } from "vitest";
import { runPipeline } from "../lib/pipeline/run";
import { verifyReport } from "../lib/report";
import mini from "./fixtures/mini-recording.json";
import { ReplayProvider, type Recording } from "./helpers/replayProvider";

describe("verifyReport", () => {
  it("reports counts, tokens and the flagged segments, and says nothing was changed", async () => {
    const rec = mini as Recording;
    const result = await runPipeline(rec.text, { llm: new ReplayProvider(rec), model: rec.model, price: null });
    const report = verifyReport(".kiro/steering/tech.md", result);
    expect(report).toContain("Telegraphese verify: .kiro/steering/tech.md");
    expect(report).toContain("LLM-judged: 5 of 7 segments SAFE: SAFE 5, RISKY 2, LOST 0");
    expect(report).toMatch(/Tokens: \d+ -> \d+ \(\d+(\.\d)?% saved/);
    expect(report).toContain("[RISKY] #5 'allowed' dropped");
    expect(report).toContain("[RISKY] #6 Compressor returned no text; original kept");
    expect(report.trim().endsWith("Report only: the file was not changed.")).toBe(true);
  });
});

// C4: the bundled samples are consistent, and every real recording replays to exactly the
// result the UI shows. Samples without a recording yet are reported, not failed.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SAMPLES } from "../fixtures";
import catalog from "../fixtures/catalog.json";
import { runPipeline } from "../lib/pipeline/run";
import type { Recording } from "../lib/recording";
import { ReplayProvider } from "./helpers/replayProvider";

const root = join(__dirname, "..");

describe("sample fixtures", () => {
  it("has 5-8 samples matching the catalog, including a Kiro steering file", () => {
    expect(SAMPLES.length).toBeGreaterThanOrEqual(5);
    expect(SAMPLES.length).toBeLessThanOrEqual(8);
    expect(SAMPLES.map((s) => s.id).sort()).toEqual(catalog.map((c) => c.id).sort());
    expect(catalog.some((c) => c.source.startsWith(".kiro/steering/"))).toBe(true);
  });

  it("sample text matches its source file (run `npm run samples` if this fails)", () => {
    for (const c of catalog) {
      const source = readFileSync(join(root, c.source), "utf8").replace(/\r\n/g, "\n");
      expect(SAMPLES.find((s) => s.id === c.id)!.text, c.id).toBe(source);
    }
  });

  it("never names a real telegraph company", () => {
    const all = JSON.stringify(SAMPLES) + JSON.stringify(catalog);
    expect(all).not.toMatch(/western union|postal telegraph/i);
  });

  for (const sample of SAMPLES) {
    const recPath = join(root, "fixtures/recordings", `${sample.id}.json`);
    const hasRecording = existsSync(recPath);
    const run = sample.recorded && hasRecording ? it : it.skip;

    it(`a recorded result exists only together with its raw recording: ${sample.id}`, () => {
      expect(!!sample.recorded).toBe(hasRecording);
    });

    run(`replays the real recording to the stored result: ${sample.id}`, async () => {
      const rec = JSON.parse(readFileSync(recPath, "utf8")) as Recording;
      expect(rec.synthetic).toBe(false);
      expect(rec.text).toBe(sample.text);
      const stored = sample.recorded!.result;
      const llm = new ReplayProvider(rec);
      const result = await runPipeline(sample.text, { llm, model: stored.model, price: stored.receipt.price });
      expect(result).toEqual(stored);
      expect(result.receipt.tokens.final).toBeLessThanOrEqual(result.receipt.tokens.original);
      for (const s of result.segments) if (s.label !== "SAFE") expect(s.used).toBe("original");
    });
  }
});

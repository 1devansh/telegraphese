// Receipt: unit tests + properties P8–P9 (design §10).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildReceipt } from "../../lib/pipeline/receipt";
import type { Label } from "../../lib/types";

const price = { inputPerMTok: 4, outputPerMTok: 20 };

describe("receipt", () => {
  it("computes savings, dollars and the LLM-judged label", () => {
    const r = buildReceipt({
      model: "claude-opus-5-5",
      price,
      tokens: { original: 1000, compressed: 500, final: 667 },
      labels: ["SAFE", "SAFE", "RISKY", "LOST"],
    });
    expect(r.percentSaved).toBe(33.3);
    expect(r.dollarsSavedPerCall).toBeCloseTo(0.001332, 12);
    expect(r.dollarsSavedPer1000).toBeCloseTo(1.332, 9);
    expect(r.counts).toEqual({ SAFE: 2, RISKY: 1, LOST: 1 });
    expect(r.fidelityLabel).toBe("LLM-judged: 2 of 4 segments SAFE");
  });

  it("returns null dollars when the model has no price (R5.4)", () => {
    const r = buildReceipt({ model: "x", price: null, tokens: { original: 10, compressed: 5, final: 5 }, labels: [] });
    expect(r.dollarsSavedPerCall).toBeNull();
    expect(r.dollarsSavedPer1000).toBeNull();
    expect(r.percentSaved).toBe(50);
  });
});

const tokens = fc.record({
  original: fc.nat({ max: 1_000_000 }),
  compressed: fc.nat({ max: 1_000_000 }),
  final: fc.nat({ max: 1_000_000 }),
});
const labels = fc.array(fc.constantFrom<Label>("SAFE", "RISKY", "LOST"), { maxLength: 50 });
const priceArb = fc.record({
  inputPerMTok: fc.double({ min: 0, max: 100, noNaN: true }),
  outputPerMTok: fc.double({ min: 0, max: 200, noNaN: true }),
});

describe("receipt properties", () => {
  it("P8: dollars equal saved tokens × price, and per-1000 is 1000 × per call", () => {
    fc.assert(
      fc.property(tokens, priceArb, labels, (t, p, l) => {
        const r = buildReceipt({ model: "m", price: p, tokens: t, labels: l });
        const saved = Math.max(0, t.original - t.final);
        expect(Math.abs(r.dollarsSavedPerCall! - (saved * p.inputPerMTok) / 1e6)).toBeLessThan(1e-12);
        expect(Math.abs(r.dollarsSavedPer1000! - r.dollarsSavedPerCall! * 1000)).toBeLessThan(1e-9);
      }),
    );
  });

  it("P9: percentSaved stays within 0–100 and label counts add up", () => {
    fc.assert(
      fc.property(tokens, labels, (t, l) => {
        const r = buildReceipt({ model: "m", price: null, tokens: t, labels: l });
        expect(r.percentSaved).toBeGreaterThanOrEqual(0);
        expect(r.percentSaved).toBeLessThanOrEqual(100);
        expect(r.counts.SAFE + r.counts.RISKY + r.counts.LOST).toBe(l.length);
      }),
    );
  });
});

import { describe, expect, it } from "vitest";
import { cleanReason, parseCompressed, parseDecoded, parseVerdicts } from "../../lib/pipeline/parse";

describe("parseCompressed", () => {
  it("keeps expected ids, ignores unknown ids, keeps the first duplicate, omits blanks", () => {
    const raw = {
      segments: [
        { id: 1, compressed: "A STOP" },
        { id: 1, compressed: "dup" },
        { id: 2, compressed: "   " },
        { id: 9, compressed: "unknown" },
        { id: "3", compressed: "string id" },
        { id: 4, compressed: 42 },
        null,
      ],
    };
    const r = parseCompressed(raw, [1, 2, 3, 4]);
    expect([...r.compressed]).toEqual([[1, "A STOP"]]);
    expect([...r.omitted]).toEqual([2, 3, 4]);
  });

  it("treats malformed output as everything omitted", () => {
    for (const raw of [null, "x", 3, {}, { segments: "no" }, []]) {
      expect([...parseCompressed(raw, [1, 2]).omitted]).toEqual([1, 2]);
    }
  });
});

describe("parseDecoded", () => {
  it("fills missing ids with empty strings", () => {
    const r = parseDecoded({ segments: [{ id: 2, decoded: "Use npm." }] }, [1, 2]);
    expect([...r]).toEqual([
      [1, ""],
      [2, "Use npm."],
    ]);
  });
});

describe("parseVerdicts", () => {
  it("accepts valid verdicts and reports missing ids", () => {
    const raw = {
      verdicts: [
        { id: 1, label: "SAFE", reason: "All facts kept." },
        { id: 2, label: "MAYBE", reason: "bad label" },
        { id: 3, label: "LOST", reason: "" },
        { id: 4, label: "RISKY", reason: "must\nbecame\tshould" },
        { id: 7, label: "SAFE", reason: "not asked" },
      ],
    };
    const r = parseVerdicts(raw, [1, 2, 3, 4]);
    expect(Object.fromEntries(r.verdicts)).toEqual({
      1: { label: "SAFE", reason: "All facts kept." },
      4: { label: "RISKY", reason: "must became should" },
    });
    expect(r.missing).toEqual([2, 3]);
  });

  it("handles malformed JSON shapes", () => {
    expect(parseVerdicts(undefined, [1]).missing).toEqual([1]);
    expect(parseVerdicts({ verdicts: [{}] }, [1]).missing).toEqual([1]);
  });

  it("cuts reasons to 160 characters on one line", () => {
    const long = "word ".repeat(100);
    const c = cleanReason(long);
    expect(c.length).toBeLessThanOrEqual(160);
    expect(c).not.toMatch(/\n/);
    expect(c.endsWith("\u2026")).toBe(true);
  });
});

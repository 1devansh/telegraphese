// Restore: unit tests + properties P5–P7 (design §10).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyFinalGuard, restore, type RestoreRow } from "../../lib/pipeline/restore";

/** Deterministic stub: roughly one token per 4 characters, at least 1. */
const stub = (t: string) => Math.max(1, Math.ceil(t.length / 4));

const label = fc.constantFrom("SAFE", "RISKY", "LOST") as fc.Arbitrary<RestoreRow["label"]>;
const rowsArb = fc
  .array(
    fc.record({
      prefix: fc.constantFrom("", " ", "\n", "\n- ", "\n## "),
      original: fc.string({ minLength: 1, maxLength: 60 }),
      compressed: fc.string({ maxLength: 80 }),
      label,
    }),
    { maxLength: 20 },
  )
  .map((rs) => rs.map((r, i): RestoreRow => ({ ...r, id: i + 1 })));
const trailingArb = fc.constantFrom("", "\n", "  \n");

const originalOf = (rows: RestoreRow[], trailing: string) => rows.map((r) => r.prefix + r.original).join("") + trailing;

describe("restore", () => {
  it("uses compressed only when SAFE and shorter", () => {
    const rows: RestoreRow[] = [
      { id: 1, prefix: "", original: "Please always use npm here.", compressed: "USE NPM STOP", label: "SAFE" },
      { id: 2, prefix: " ", original: "Must not log keys.", compressed: "NO KEYS", label: "RISKY" },
      { id: 3, prefix: " ", original: "Hi.", compressed: "HELLO THERE FRIEND", label: "SAFE" },
    ];
    const r = restore(rows, "\n", stub);
    expect(r.choices.map((c) => c.used)).toEqual(["compressed", "original", "original"]);
    expect(r.finalText).toBe("USE NPM STOP Must not log keys. Hi.\n");
  });

  it("keeps the original when a count is unknown", () => {
    const rows: RestoreRow[] = [{ id: 1, prefix: "", original: "Long sentence here.", compressed: "X", label: "SAFE" }];
    expect(restore(rows, "", () => undefined).choices[0].used).toBe("original");
  });

  it("final guard falls back to the original text when final > original", () => {
    const rows: RestoreRow[] = [{ id: 1, prefix: "", original: "abcd", compressed: "ab", label: "SAFE" }];
    const r = restore(rows, "", stub);
    expect(applyFinalGuard(r, rows, "abcd", { original: 5, final: 6 })).toEqual({
      choices: [{ id: 1, used: "original", text: "abcd" }],
      finalText: "abcd",
      applied: true,
    });
    expect(applyFinalGuard(r, rows, "abcd", { original: 5, final: 5 }).applied).toBe(false);
  });
});

describe("restore properties", () => {
  it("P5: every RISKY or LOST segment is kept verbatim and appears in the final text", () => {
    fc.assert(
      fc.property(rowsArb, trailingArb, (rows, trailing) => {
        const r = restore(rows, trailing, stub);
        rows.forEach((row, i) => {
          if (row.label !== "SAFE") {
            expect(r.choices[i]).toEqual({ id: row.id, used: "original", text: row.original });
            expect(r.finalText).toContain(row.original);
          }
        });
      }),
    );
  });

  it("P6: order is kept and finalText is prefixes + choices + trailing", () => {
    fc.assert(
      fc.property(rowsArb, trailingArb, (rows, trailing) => {
        const r = restore(rows, trailing, stub);
        expect(r.choices.map((c) => c.id)).toEqual(rows.map((x) => x.id));
        expect(r.finalText).toBe(rows.map((x, i) => x.prefix + r.choices[i].text).join("") + trailing);
      }),
    );
  });

  it("P7: each chosen text never costs more than its original, and final ≤ original after the guard", () => {
    fc.assert(
      fc.property(rowsArb, trailingArb, (rows, trailing) => {
        const r = restore(rows, trailing, stub);
        rows.forEach((row, i) => expect(stub(r.choices[i].text)).toBeLessThanOrEqual(stub(row.original)));
        const originalText = originalOf(rows, trailing);
        const tokens = { original: stub(originalText), final: stub(r.finalText) };
        const guarded = applyFinalGuard(r, rows, originalText, tokens);
        expect(stub(guarded.finalText)).toBeLessThanOrEqual(stub(originalText));
      }),
    );
  });
});

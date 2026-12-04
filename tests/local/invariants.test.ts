import { describe, expect, it } from "vitest";
import { checkInvariants, extractInvariants } from "../../lib/local/invariants";

describe("invariant extraction", () => {
  it("finds numbers, rule words, spans, ALL-CAPS tokens and mid-sentence names", () => {
    const items = extractInvariants(
      "Refunds for Lumen Cloud must be made within 30 days, never via `refund()`; see https://x.example/a or email a@b.example, JSON only, $4 per 1,000 calls.",
    );
    expect(items).toEqual(
      expect.arrayContaining(["30days", "$4", "1000calls", "must", "never", "or", "only", "`refund()`", "https://x.example/a", "a@b.example", "JSON", "Lumen", "Cloud"]),
    );
    // A capitalised first word of a sentence is not a name.
    expect(items).not.toContain("Refunds");
  });

  it("counts repeated items as a multiset", () => {
    expect(extractInvariants("Do not run it. Do not stop it.").filter((i) => i === "not")).toHaveLength(2);
  });
});

describe("invariant check", () => {
  it("treats n't as not, and cannot as can not", () => {
    expect(checkInvariants("Do not push.", "Don't push.").ok).toBe(true);
    expect(checkInvariants("You cannot push.", "You can not push.").ok).toBe(true);
    expect(checkInvariants("You can't push.", "You cannot push.").ok).toBe(true);
  });

  it("catches a dropped negation, number or name", () => {
    expect(checkInvariants("Do not push to main.", "Push to main.")).toEqual({ ok: false, missing: ["not"] });
    expect(checkInvariants("Keep it under 120 words.", "Keep it short.")).toEqual({ ok: false, missing: ["120words"] });
    expect(checkInvariants("Write to Mrs Okafor today.", "Write to landlord today.")).toEqual({ ok: false, missing: ["Mrs", "Okafor"] });
    expect(checkInvariants("Run `npm test` first.", "Run npm test first.").missing).toEqual(["`npm test`"]);
  });

  it("matches words case-insensitively and code exactly", () => {
    expect(checkInvariants("Never use the Okafor API.", "NEVER use okafor api.").ok).toBe(true);
    expect(checkInvariants("Call `Foo` now.", "Call `foo` now.").ok).toBe(false);
    // A name that becomes the first word after a dropped article still counts.
    expect(checkInvariants("Ask the Lumen team.", "Lumen team.").ok).toBe(true);
  });

  it("passes when nothing must survive", () => {
    expect(checkInvariants("Hello there.", "Hi.")).toEqual({ ok: true, missing: [] });
  });
});

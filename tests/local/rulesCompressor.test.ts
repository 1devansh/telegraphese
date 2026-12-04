import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkInvariants } from "../../lib/local/invariants";
import { compressRules, compressText } from "../../lib/local/rulesCompressor";
import { split } from "../../lib/sentences";
import type { Segment } from "../../lib/types";

const seg = (id: number, text: string, kind: Segment["kind"] = "sentence"): Segment => ({ id, text, kind, prefix: "" });

describe("rules compressor", () => {
  it("drops politeness, filler and articles", () => {
    expect(compressText("Please always greet the customer warmly.")).toBe("Always greet customer warmly.");
    expect(compressText("Basically, we would really like you to keep the answers short.")).toBe("Keep answers short.");
    expect(compressText("It is very important that you do not guess.")).toBe("You do not guess.");
    expect(compressText("Make sure that you run a build.")).toBe("Run build.");
  });

  it("rewrites wordy phrases and keeps capitalisation", () => {
    expect(compressText("In order to save money, use a cache.")).toBe("To save money, use cache.");
    expect(compressText("Wait due to the fact that the API is slow.")).toBe("Wait because API is slow.");
    expect(compressText("Tests as well as docs are able to change prior to release.")).toBe("Tests and docs can change before release.");
    expect(compressText("Always say that the build failed.")).toBe("Always say build failed.");
    expect(compressText("You should make sure to log errors.")).toBe("Should log errors.");
  });

  it("leaves protected spans untouched", () => {
    const text =
      'Please run `the a very test` and say "the very best", then read ./the/a.md, /etc/the.conf and https://x.example/the/a then mail a.the@x.example with {{the name}} and ${the_var} in 30 days.';
    const out = compressText(text);
    for (const span of ["`the a very test`", '"the very best"', "./the/a.md", "/etc/the.conf", "https://x.example/the/a", "a.the@x.example", "{{the name}}", "${the_var}", "30 days"]) {
      expect(out).toContain(span);
    }
    expect(out.startsWith("Run ")).toBe(true);
  });

  it("never drops negations, modals or quantifiers", () => {
    const text =
      "You must not, cannot and should never log any keys; only each admin may, unless the user can't, at least once and no more than every 2 hours, except if none or all or neither, nor without exactly one, until before after, shall might always.";
    const out = compressText(text);
    expect(checkInvariants(text, out)).toEqual({ ok: true, missing: [] });
    for (const w of ["not", "cannot", "never", "any", "only", "each", "may", "unless", "can't", "at least", "no", "more than", "every", "except", "if", "none", "all", "neither", "nor", "without", "exactly", "until", "before", "after", "shall", "might", "always", "and", "or", "must", "should"]) {
      expect(out).toContain(w);
    }
  });

  it("keeps verbatim segments and never returns an empty segment", () => {
    const m = compressRules([seg(1, "```\nplease the code\n```", "verbatim"), seg(2, "Please."), seg(3, "The, a, an."), seg(4, "Kindly")]);
    expect(m.get(1)).toBe("```\nplease the code\n```");
    expect(m.get(2)).toBe("Please.");
    expect(m.get(3)).toBe("The, a, an.");
    expect(m.get(4)).toBe("Kindly");
  });

  it("is deterministic and never empties a non-blank segment", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (text) => {
        const { segments } = split(text);
        const a = compressRules(segments);
        const b = compressRules(segments);
        expect([...a]).toEqual([...b]);
        for (const s of segments) expect(a.get(s.id)!.trim()).not.toBe("");
      }),
    );
  });
});

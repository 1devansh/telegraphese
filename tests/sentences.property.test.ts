// Property-based tests for the splitter (design §10, P1–P4).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { join, split } from "../lib/sentences";

const RUNS = { numRuns: 500 };

// Markdown-ish generator: realistic prompt structure, including awkward edges.
const word = fc.stringMatching(/^[A-Za-z0-9_./`'-]{1,10}$/);
const sentence = fc
  .tuple(fc.array(word, { minLength: 1, maxLength: 8 }), fc.constantFrom(".", "!", "?", "", ".)", "...", ":"))
  .map(([ws, end]) => ws.join(" ") + end);
const eol = fc.constantFrom("\n", "\r\n");
const block = fc.oneof(
  fc.array(sentence, { minLength: 1, maxLength: 4 }).map((s) => s.join(" ")),
  sentence.map((s) => `# ${s}`),
  sentence.map((s) => `## ${s}`),
  sentence.map((s) => `- ${s}`),
  sentence.map((s) => `  * ${s}\n    ${s}`),
  sentence.map((s) => `1. ${s}`),
  sentence.map((s) => `> ${s}`),
  sentence.map((s) => `| ${s} | x |`),
  fc.constant("---"),
  fc.constant(""),
  fc.constant("   "),
  fc.array(sentence, { maxLength: 3 }).map((s) => "```ts\n" + s.join("\n") + "\n```"),
);
const markdown = fc.tuple(fc.array(fc.tuple(block, eol), { maxLength: 12 }), fc.boolean()).map(
  ([parts, frontMatter]) => (frontMatter ? "---\ninclusion: always\n---\n" : "") + parts.map(([b, e]) => b + e).join(""),
);

// Arbitrary strings, biased toward characters the splitter cares about.
const anyText = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 200 }),
  fc.string({
    unit: fc.constantFrom("a", "B", "1", " ", "\t", "\n", "\r", ".", "!", "?", "#", "-", "*", "`", "~", "|", ">", ")", "\u00a0", "é"),
    maxLength: 200,
  }),
  markdown,
);

describe("split properties", () => {
  it("P1: join(split(s)) reproduces s exactly", () => {
    fc.assert(
      fc.property(anyText, (s) => {
        const r = split(s);
        expect(join(r.segments, r.trailing)).toBe(s);
      }),
      RUNS,
    );
  });

  it("P2: no segment is empty or whitespace-only", () => {
    fc.assert(
      fc.property(anyText, (s) => {
        for (const seg of split(s).segments) expect(seg.text).toMatch(/\S/);
      }),
      RUNS,
    );
  });

  it("P3: ids are exactly 1..n in order", () => {
    fc.assert(
      fc.property(anyText, (s) => {
        const ids = split(s).segments.map((x) => x.id);
        expect(ids).toEqual(ids.map((_, i) => i + 1));
      }),
      RUNS,
    );
  });

  it("P4: a fenced code block comes out as one verbatim segment equal to the block", () => {
    fc.assert(
      fc.property(markdown, fc.array(sentence, { maxLength: 4 }), markdown, (before, codeLines, after) => {
        // Close any fence the surrounding text might have left open, so ours is unambiguous.
        const code = "```js\n" + codeLines.join("\n") + "\n```";
        const input = `${before}\n\n${code}\n\n${after}`;
        if ((before.match(/^ {0,3}```/gm) ?? []).length % 2 === 1) return; // before ends inside a fence
        const segs = split(input).segments;
        expect(segs.some((x) => x.kind === "verbatim" && x.text === code)).toBe(true);
      }),
      RUNS,
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  buildWindows,
  compressSegmentsWith,
  compressTextWith,
  fenceRanges,
  forcedWords,
  keepProbability,
  reassemble,
  selectKeep,
  splitWords,
  wordProbabilities,
  type KeepDropModel,
} from "../../lib/local/keepDrop";
import { split } from "../../lib/sentences";

const CLS = 101;
const SEP = 102;

/**
 * Fake tokenizer: each word splits into 3-character pieces. A word's first piece gets an id from
 * the vocabulary (so the fake model can score it); later pieces get 900+.
 */
function fakeModel(scores: Record<string, number>, calls: number[][] = []): KeepDropModel {
  const vocab = new Map<string, number>();
  const byId = new Map<number, number>();
  return {
    cls: CLS,
    sep: SEP,
    encodeWord: (word) => {
      if (!vocab.has(word)) {
        const id = 1000 + vocab.size;
        vocab.set(word, id);
        byId.set(id, scores[word] ?? 0);
      }
      const rest = Math.max(0, Math.ceil(word.length / 3) - 1);
      return [vocab.get(word)!, ...Array.from({ length: rest }, (_, i) => 900 + i)];
    },
    logits: async (ids) => {
      calls.push(ids);
      // [drop, keep]: keep logit is the word's score, drop logit 0.
      return ids.flatMap((id) => [0, byId.get(id) ?? 0]);
    },
  };
}

describe("buildWindows", () => {
  it("windows sub-tokens with [CLS]/[SEP], overlapping by the stride, and maps each word's first sub-token", () => {
    const windows = buildWindows([[1, 2], [3], [4, 5, 6], [7]], { cls: CLS, sep: SEP, maxLength: 5, stride: 1 });
    expect(windows).toEqual([
      { ids: [CLS, 1, 2, 3, SEP], firsts: [{ word: 0, pos: 1 }, { word: 1, pos: 3 }] },
      { ids: [CLS, 3, 4, 5, SEP], firsts: [{ word: 1, pos: 1 }, { word: 2, pos: 2 }] },
      { ids: [CLS, 5, 6, 7, SEP], firsts: [{ word: 3, pos: 3 }] },
    ]);
  });

  it("fits short input in one window and never exceeds maxLength", () => {
    expect(buildWindows([[1], [2]], { cls: CLS, sep: SEP, maxLength: 512, stride: 128 })).toEqual([
      { ids: [CLS, 1, 2, SEP], firsts: [{ word: 0, pos: 1 }, { word: 1, pos: 2 }] },
    ]);
    const many = Array.from({ length: 1300 }, (_, i) => [i, i]);
    const windows = buildWindows(many, { cls: CLS, sep: SEP, maxLength: 512, stride: 128 });
    expect(windows.every((w) => w.ids.length <= 512)).toBe(true);
    const seen = new Set(windows.flatMap((w) => w.firsts.map((f) => f.word)));
    expect(seen.size).toBe(1300);
  });

  it("returns no windows for no sub-tokens", () => {
    expect(buildWindows([[], []], { cls: CLS, sep: SEP, maxLength: 8, stride: 2 })).toEqual([]);
  });
});

describe("wordProbabilities", () => {
  it("softmaxes each first sub-token and averages a word across overlapping windows", () => {
    const windows = buildWindows([[1], [2]], { cls: CLS, sep: SEP, maxLength: 3, stride: 0 });
    expect(windows).toHaveLength(2);
    // Window 0 scores word 0 at keep logit 2; window 1 scores word 1 at -2.
    const probs = wordProbabilities(windows, [[0, 0, 0, 2, 0, 0], [0, 0, 0, -2, 0, 0]], 2);
    expect(probs[0]).toBeCloseTo(keepProbability(0, 2));
    expect(probs[1]).toBeCloseTo(keepProbability(0, -2));

    const overlap = [
      { ids: [CLS, 1, SEP], firsts: [{ word: 0, pos: 1 }] },
      { ids: [CLS, 1, SEP], firsts: [{ word: 0, pos: 1 }] },
    ];
    const avg = wordProbabilities(overlap, [[0, 0, 0, 10, 0, 0], [0, 0, 0, -10, 0, 0]], 2);
    expect(avg[0]).toBeCloseTo(0.5);
    expect(avg[1]).toBeNull();
  });
});

describe("selectKeep", () => {
  it("keeps the top ceil(rate * n) plus every forced word", () => {
    expect(selectKeep([0.9, 0.1, 0.5, 0.2], [false, false, false, true], 0.5)).toEqual([true, false, true, true]);
    expect(selectKeep([0.9, 0.1, 0.5], [false, false, false], 0.5)).toEqual([true, false, true]);
  });

  it("keeps words with no probability and always keeps at least one word", () => {
    expect(selectKeep([0.2, null], [false, false], 0)).toEqual([false, true]);
    expect(selectKeep([0.2, 0.7], [false, false], 0)).toEqual([false, true]);
  });
});

describe("reassemble", () => {
  it("keeps each kept word's trailing whitespace, line breaks and indentation", () => {
    const text = "- Please run the tests\n  - and then deploy\n";
    const parts = splitWords(text);
    const keep = parts.words.map((w) => !["Please", "the", "and", "then"].includes(w.text));
    expect(reassemble(parts, keep)).toBe("- run tests\n  - deploy\n");
  });

  it("keeps a line break that sits on a dropped word", () => {
    const text = "Run it now\nplease\nDeploy";
    const parts = splitWords(text);
    expect(reassemble(parts, parts.words.map((w) => w.text !== "now" && w.text !== "please"))).toBe("Run it\nDeploy");
  });

  it("keeps the leading whitespace", () => {
    const parts = splitWords("  hello there  ");
    expect(reassemble(parts, [false, true])).toBe("  there  ");
  });
});

describe("forced words", () => {
  it("forces numbers, negations, names and line markers", () => {
    const text = "Please do not push 3 files to Vercel today.\n- maybe";
    const { words } = splitWords(text);
    const forced = forcedWords(text, words);
    const kept = words.filter((_, i) => forced[i]).map((w) => w.text);
    expect(kept).toEqual(expect.arrayContaining(["not", "3", "Vercel", "-"]));
    expect(kept).not.toContain("Please");
  });

  it("finds fenced blocks, closed or not", () => {
    const text = "a\n```js\nx = 1\n```\nb\n~~~\nopen";
    const ranges = fenceRanges(text);
    expect(ranges.map((r) => text.slice(r.start, r.end))).toEqual(["```js\nx = 1\n```", "~~~\nopen"]);
  });
});

describe("compressTextWith", () => {
  it("drops low-scoring words, keeps forced ones and copies fenced code verbatim", async () => {
    const text = "Please kindly build the app:\n```\nnpm   run build\n  --verbose\n```\nthen stop.";
    const model = fakeModel({ Please: -5, kindly: -5, the: -2, build: 5, "app:": 4, then: -3, "stop.": 3 });
    const out = await compressTextWith(text, model, { rate: 0.3 });
    expect(out).toContain("```\nnpm   run build\n  --verbose\n```");
    expect(out).not.toContain("Please");
    expect(out).not.toContain("kindly");
    expect(out.endsWith("```\nstop.")).toBe(true);
  });

  it("runs the model over windows with stride and keeps every word reachable", async () => {
    const words = Array.from({ length: 40 }, (_, i) => `w${i}`);
    const calls: number[][] = [];
    const scores = Object.fromEntries(words.map((w, i) => [w, i % 2 === 0 ? 3 : -3]));
    const out = await compressTextWith(words.join(" "), fakeModel(scores, calls), { rate: 0.5, maxLength: 12, stride: 4 });
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((ids) => ids.length <= 12 && ids[0] === CLS && ids.at(-1) === SEP)).toBe(true);
    expect(out).toBe(words.filter((_, i) => i % 2 === 0).join(" "));
  });

  it("never returns an empty segment", async () => {
    const out = await compressTextWith("so very", fakeModel({ so: -9, very: -9 }), { rate: 0 });
    expect(out.trim()).not.toBe("");
  });

  it("returns verbatim segments unchanged", async () => {
    const { segments } = split("Please run it.\n\n```\ncode  here\n```\n");
    const out = await compressSegmentsWith(segments, fakeModel({}), { rate: 0.1 });
    for (const s of segments) if (s.kind === "verbatim") expect(out.get(s.id)).toBe(s.text);
    expect(out.size).toBe(segments.length);
  });
});

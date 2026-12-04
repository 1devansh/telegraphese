// Pure parts of the trained keep/drop compressor: word splitting, windowing over sub-tokens,
// keep probabilities, top-k selection with forced keeps and whitespace-preserving reassembly.
// Browser-safe; the tokenizer and the model are injected, so tests run with fakes.

import type { Segment } from "../types";
import { mustKeepRanges } from "./invariants";

/** A whitespace-separated word, its start offset in the text and the whitespace after it. */
export type Word = { text: string; ws: string; start: number };
export type SplitWords = { lead: string; words: Word[] };

export function splitWords(text: string): SplitWords {
  const lead = text.match(/^\s*/)![0];
  const words: Word[] = [];
  const re = /(\S+)(\s*)/g;
  re.lastIndex = lead.length;
  for (let m = re.exec(text); m; m = re.exec(text)) words.push({ text: m[1], ws: m[2], start: m.index });
  return { lead, words };
}

/** Fenced code blocks (``` or ~~~) inside a text, as character ranges. An unclosed fence runs to the end. */
export function fenceRanges(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const open = /^ {0,3}(`{3,}|~{3,})[^\n]*$/gm;
  for (let m = open.exec(text); m; m = open.exec(text)) {
    const fence = m[1];
    const close = new RegExp(`^ {0,3}\\${fence[0]}{${fence.length},}[ \\t]*$`, "gm");
    close.lastIndex = m.index + m[0].length;
    const c = close.exec(text);
    const end = c ? c.index + c[0].length : text.length;
    out.push({ start: m.index, end });
    open.lastIndex = Math.max(end, m.index + m[0].length + 1);
  }
  return out;
}

const LINE_MARKER = /^(?:[-*+>]|#{1,6}|\d{1,9}[.)])$/;

/** Words that must survive: inside a must-never-change item or a fenced block, or a list/heading marker that starts a line. */
export function forcedWords(text: string, words: Word[]): boolean[] {
  const ranges = [...mustKeepRanges(text), ...fenceRanges(text)];
  return words.map((w, i) => {
    const end = w.start + w.text.length;
    if (ranges.some((r) => r.start < end && r.end > w.start)) return true;
    const lineStart = i === 0 ? /(?:^|\n)\s*$/.test(text.slice(0, w.start)) : words[i - 1].ws.includes("\n");
    return lineStart && LINE_MARKER.test(w.text);
  });
}

/** One model input: ids with [CLS]/[SEP], and where each word's first sub-token sits in it. */
export type Window = { ids: number[]; firsts: { word: number; pos: number }[] };

export type WindowOptions = { cls: number; sep: number; maxLength: number; stride: number };

/**
 * Windows over the concatenated sub-tokens of `wordIds` (one id list per word), each at most
 * `maxLength` ids including [CLS] and [SEP], overlapping by `stride` sub-tokens. Words with no
 * sub-tokens get no position.
 */
export function buildWindows(wordIds: number[][], { cls, sep, maxLength, stride }: WindowOptions): Window[] {
  const flat: number[] = [];
  const firstAt = new Map<number, number>();
  wordIds.forEach((ids, word) => {
    if (ids.length > 0) firstAt.set(flat.length, word);
    flat.push(...ids);
  });
  if (flat.length === 0) return [];
  const capacity = Math.max(1, maxLength - 2);
  const step = Math.max(1, capacity - Math.max(0, stride));
  const windows: Window[] = [];
  for (let start = 0; ; start += step) {
    const end = Math.min(flat.length, start + capacity);
    const firsts: Window["firsts"] = [];
    for (let i = start; i < end; i++) {
      const word = firstAt.get(i);
      if (word !== undefined) firsts.push({ word, pos: i - start + 1 });
    }
    windows.push({ ids: [cls, ...flat.slice(start, end), sep], firsts });
    if (end >= flat.length) break;
  }
  return windows;
}

/** P(keep) from a [drop, keep] logit pair. */
export function keepProbability(drop: number, keep: number): number {
  return 1 / (1 + Math.exp(drop - keep));
}

/**
 * Average keep probability per word across windows. `logits[w]` is the flattened [len, 2]
 * output of window `w`. Words that never appear get null.
 */
export function wordProbabilities(windows: Window[], logits: ArrayLike<number>[], nWords: number): (number | null)[] {
  const sum = new Array<number>(nWords).fill(0);
  const seen = new Array<number>(nWords).fill(0);
  windows.forEach((win, w) => {
    const l = logits[w];
    for (const { word, pos } of win.firsts) {
      sum[word] += keepProbability(Number(l[pos * 2]), Number(l[pos * 2 + 1]));
      seen[word]++;
    }
  });
  return sum.map((s, i) => (seen[i] > 0 ? s / seen[i] : null));
}

/**
 * Keeps the top ceil(rate * n) words by probability (earlier words win ties) plus every forced
 * word. Words with no probability are kept. At least one word is always kept.
 */
export function selectKeep(probs: (number | null)[], forced: boolean[], rate: number): boolean[] {
  const n = probs.length;
  const keep = probs.map((p, i) => p === null || forced[i] === true);
  const k = Math.min(n, Math.ceil(Math.max(0, rate) * n));
  const ranked = probs
    .map((p, i) => ({ p: p ?? Infinity, i }))
    .sort((a, b) => b.p - a.p || a.i - b.i);
  for (const { i } of ranked.slice(0, k)) keep[i] = true;
  if (n > 0 && !keep.some(Boolean)) keep[ranked[0].i] = true;
  return keep;
}

/**
 * Rebuilds the text from kept words. Each kept word brings its own trailing whitespace, except
 * that a line break inside a dropped run survives (with the next line's indentation). The
 * leading and trailing whitespace of the original stay as they were.
 */
export function reassemble({ lead, words }: SplitWords, keep: boolean[]): string {
  if (words.length === 0) return lead;
  let out = "";
  let pending = "";
  let any = false;
  words.forEach((w, i) => {
    if (keep[i]) {
      out += (any ? pending : "") + w.text;
      pending = w.ws;
      any = true;
    } else if (w.ws.includes("\n") && any) {
      pending = w.ws;
    }
  });
  if (!any) return lead + words.map((w) => w.text + w.ws).join("");
  return lead + out + words[words.length - 1].ws;
}

/** The tokenizer and model calls the compressor needs; the browser module supplies real ones. */
export type KeepDropModel = {
  /** Sub-token ids for one word, without special tokens. */
  encodeWord: (word: string) => number[];
  cls: number;
  sep: number;
  /** Flattened [len, 2] logits for one window of ids. */
  logits: (ids: number[]) => Promise<ArrayLike<number>>;
};

export type KeepDropOptions = { rate: number; maxLength?: number; stride?: number };

export const DEFAULT_MAX_LENGTH = 512;
export const DEFAULT_STRIDE = 128;

/** Compresses one text: whole fenced blocks and must-never-change words are kept. Never returns an empty string. */
export async function compressTextWith(text: string, model: KeepDropModel, opts: KeepDropOptions): Promise<string> {
  const parts = splitWords(text);
  const { words } = parts;
  if (words.length === 0) return text;
  const forced = forcedWords(text, words);
  // Forced words are encoded too: they give the model context.
  const wordIds = words.map((w) => model.encodeWord(w.text));
  const windows = buildWindows(wordIds, {
    cls: model.cls,
    sep: model.sep,
    maxLength: opts.maxLength ?? DEFAULT_MAX_LENGTH,
    stride: opts.stride ?? DEFAULT_STRIDE,
  });
  const logits: ArrayLike<number>[] = [];
  for (const w of windows) logits.push(await model.logits(w.ids));
  const probs = wordProbabilities(windows, logits, words.length);
  const out = reassemble(parts, selectKeep(probs, forced, opts.rate));
  return out.trim() === "" ? text : out;
}

/** Compressed text for every segment id. Verbatim segments come back unchanged. */
export async function compressSegmentsWith(segments: Segment[], model: KeepDropModel, opts: KeepDropOptions): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (const s of segments) out.set(s.id, s.kind === "verbatim" ? s.text : await compressTextWith(s.text, model, opts));
  return out;
}

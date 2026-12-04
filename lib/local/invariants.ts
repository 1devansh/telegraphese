// Offline must-never-change check for the local compressor modes. Pure and browser-safe.
//
// An "invariant" is an item a faithful rewrite has to keep: a number with its unit, a negation,
// a modal or quantifier, a code span, quote, URL, path, email or placeholder, an ALL-CAPS token,
// or a capitalised name. The check passes when the rewrite keeps at least as many of each.

export type SpanKind = "code" | "placeholder" | "url" | "email" | "quote" | "path" | "number";
export type Span = { start: number; end: number; kind: SpanKind };

const PATH = /(?<![\p{L}\p{N}_@:/\\.~-])(?:\.{1,2}[/\\]|~[/\\]|[/\\])?[\p{L}\p{N}_.-]+(?:[/\\][\p{L}\p{N}_.-]+)*[/\\]?/gu;

const UNITS =
  "percent|ms|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?|words?|characters?|chars?|tokens?|lines?|items?|calls?|times|requests?|KB|MB|GB|TB|kB|px|rem|em|USD|EUR|GBP";
/** A number with optional currency and unit: "$4", "30 days", "1,000", "12.5%", "10k". */
const NUMBER = new RegExp(
  `(?<![\\p{L}\\p{N}_.])[$€£¥]?\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:%|[ \\t]?(?:${UNITS})\\b|(?:k|K|M|B|x|h|s|m)\\b)?`,
  "gu",
);

function isPath(m: string): boolean {
  if (!/[/\\]/.test(m)) return false;
  if (/^(?:\.{1,2}[/\\]|~[/\\]|[/\\])/.test(m)) return true;
  const last = m.replace(/[/\\]+$/, "").split(/[/\\]/).pop() ?? "";
  return /[^.]\.[A-Za-z0-9]{1,8}$/.test(last);
}

const PATTERNS: { kind: SpanKind; re: RegExp; accept?: (m: string) => boolean }[] = [
  { kind: "code", re: /`[^`\n]+`/g },
  { kind: "placeholder", re: /\{\{[^{}\n]*\}\}|\$\{[^{}\n]*\}/g },
  { kind: "url", re: /\b(?:https?:\/\/|www\.)[^\s<>"'`]*[^\s<>"'`.,;:!?)\]]/g },
  { kind: "email", re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  {
    kind: "quote",
    re: /"[^"\n]*"|\u201c[^\u201d\n]*\u201d|(?<![\p{L}\p{N}])\u2018[^\u2019\n]*\u2019(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])'[^'\n]+'(?![\p{L}\p{N}])/gu,
  },
  { kind: "path", re: PATH, accept: isPath },
  { kind: "number", re: NUMBER },
];

/**
 * Spans that must never be edited, earliest first, non-overlapping. Where two candidates
 * overlap, the one that starts first (then the longer one) wins.
 */
export function protectedSpans(text: string): Span[] {
  const found: (Span & { rank: number })[] = [];
  PATTERNS.forEach(({ kind, re, accept }, rank) => {
    for (const m of text.matchAll(re)) {
      let s = m[0];
      if (kind === "path") s = s.replace(/\.+$/, "");
      if (!s || (accept && !accept(s))) continue;
      found.push({ start: m.index!, end: m.index! + s.length, kind, rank });
    }
  });
  found.sort((a, b) => a.start - b.start || b.end - a.end || a.rank - b.rank);
  const out: Span[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start < at) continue;
    out.push({ start: f.start, end: f.end, kind: f.kind });
    at = f.end;
  }
  return out;
}

const NEGATIONS = ["not", "no", "never", "without", "none", "nor", "neither"];
const MODALS = [
  "must", "shall", "should", "may", "might", "can", "always", "only", "every", "all", "any", "each", "exactly",
  "unless", "except", "until", "before", "after", "if", "or", "and",
];
/** Words the local compressor never drops or changes. */
export const RULE_WORDS: ReadonlySet<string> = new Set([...NEGATIONS, ...MODALS, "cannot"]);
const RULE_PHRASES = ["at least", "at most", "more than", "less than", "fewer than"];
const PHRASE_RES = RULE_PHRASES.map((p) => ({ p, re: new RegExp(`\\b${p.replace(" ", "\\s+")}\\b`, "gi") }));

const TOKEN = /[\p{L}\p{N}]+(?:['\u2019]\p{L}+)*/gu;

/** Rule-word items a token stands for: "don't" -> not, "can't" / "cannot" -> can + not. */
function ruleItems(token: string): string[] {
  const t = token.toLowerCase().replace(/\u2019/g, "'");
  if (t === "cannot") return ["can", "not"];
  if (t.endsWith("n't")) {
    const base = t.slice(0, -3);
    const word = base === "ca" ? "can" : base === "sha" ? "shall" : base;
    return RULE_WORDS.has(word) ? [word, "not"] : ["not"];
  }
  return RULE_WORDS.has(t) ? [t] : [];
}

function isSentenceStart(text: string, index: number): boolean {
  return /(?:^|[.!?:;]|\n)[\s"'\u201c\u2018(\[*_#>+-]*(?:\d+[.)]\s*)?$/u.test(text.slice(0, index));
}

function mask(text: string, spans: Span[]): string {
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += text.slice(at, s.start) + " ".repeat(s.end - s.start);
    at = s.end;
  }
  return out + text.slice(at);
}

const normaliseNumber = (n: string) => n.replace(/[,\s]/g, "").toLowerCase().replace(/percent$/, "%");
const numbersIn = (text: string) => [...text.matchAll(NUMBER)].map((m) => normaliseNumber(m[0]));

function phraseItems(masked: string): string[] {
  return PHRASE_RES.flatMap(({ p, re }) => [...masked.matchAll(re)].map(() => p));
}

type Item = { key: string; label: string };

function collect(text: string): Item[] {
  const spans = protectedSpans(text);
  const items: Item[] = [];
  for (const s of spans) {
    if (s.kind !== "number") {
      const v = text.slice(s.start, s.end);
      items.push({ key: `x:${v}`, label: v });
    }
  }
  for (const n of numbersIn(text)) items.push({ key: `n:${n}`, label: n });
  const masked = mask(text, spans);
  for (const m of masked.matchAll(TOKEN)) {
    const tok = m[0];
    const rules = ruleItems(tok);
    if (rules.length > 0) {
      for (const r of rules) items.push({ key: `w:${r}`, label: r });
      continue;
    }
    if (tok.length < 2 || !/^\p{Lu}/u.test(tok)) continue;
    const caps = /^\p{Lu}[\p{Lu}\p{N}_]+$/u.test(tok);
    if (caps || !isSentenceStart(masked, m.index!)) items.push({ key: `w:${tok.toLowerCase()}`, label: tok });
  }
  for (const p of phraseItems(masked)) items.push({ key: `w:${p}`, label: p });
  return items;
}

/**
 * Character ranges of every must-never-change item in `text`: protected spans, rule words and
 * phrases, ALL-CAPS tokens and capitalised names. A compressor that keeps every word touching
 * one of these ranges passes checkInvariants for that text.
 */
export function mustKeepRanges(text: string): { start: number; end: number }[] {
  const spans = protectedSpans(text);
  const out: { start: number; end: number }[] = spans.map(({ start, end }) => ({ start, end }));
  const masked = mask(text, spans);
  for (const m of masked.matchAll(TOKEN)) {
    const tok = m[0];
    const start = m.index!;
    const range = { start, end: start + tok.length };
    if (ruleItems(tok).length > 0) {
      out.push(range);
      continue;
    }
    if (tok.length < 2 || !/^\p{Lu}/u.test(tok)) continue;
    const caps = /^\p{Lu}[\p{Lu}\p{N}_]+$/u.test(tok);
    if (caps || !isSentenceStart(masked, start)) out.push(range);
  }
  for (const { re } of PHRASE_RES) for (const m of masked.matchAll(re)) out.push({ start: m.index!, end: m.index! + m[0].length });
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** How often each key occurs in a rewrite, matched the same way the items were found. */
function available(text: string, keys: Set<string>): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (k: string) => counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const k of keys) {
    if (!k.startsWith("x:")) continue;
    const v = k.slice(2);
    let n = 0;
    for (let i = text.indexOf(v); i !== -1; i = text.indexOf(v, i + v.length)) n++;
    counts.set(k, n);
  }
  for (const n of numbersIn(text)) add(`n:${n}`);
  const masked = mask(text, protectedSpans(text));
  for (const m of masked.matchAll(TOKEN)) {
    const rules = ruleItems(m[0]);
    if (rules.length > 0) rules.forEach((r) => add(`w:${r}`));
    else add(`w:${m[0].toLowerCase()}`);
  }
  for (const p of phraseItems(masked)) add(`w:${p}`);
  return counts;
}

/** The multiset of items that must survive a rewrite of `text`. */
export function extractInvariants(text: string): string[] {
  return collect(text).map((i) => i.label);
}

/** ok when every item of `original` occurs at least as often in `compressed`. */
export function checkInvariants(original: string, compressed: string): { ok: boolean; missing: string[] } {
  const items = collect(original);
  const need = new Map<string, { n: number; label: string }>();
  for (const i of items) need.set(i.key, { n: (need.get(i.key)?.n ?? 0) + 1, label: i.label });
  const have = available(compressed, new Set(need.keys()));
  const missing: string[] = [];
  for (const [key, { n, label }] of need) if ((have.get(key) ?? 0) < n) missing.push(label);
  return { ok: missing.length === 0, missing };
}

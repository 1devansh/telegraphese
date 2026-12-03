// Deterministic segment splitter (design §3.1). No model calls.
//
// The scanner emits a stream of pieces, each either separator text (whitespace and Markdown
// markers) or content. The pieces always concatenate back to the input, so
// join(split(x)) === x holds for every string by construction.

import type { Segment, SegmentKind, SplitResult } from "./types";

type Piece = { sep: string } | { content: string; kind: SegmentKind };

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^( {0,3}#{1,6}[ \t]+)(.*)$/;
const LIST_ITEM = /^(\s*(?:[-*+]|\d{1,9}[.)])[ \t]+)(.*)$/;
const BLOCKQUOTE = /^(\s*>[ \t]?)(.*)$/;
const TABLE_ROW = /^\s*\|/;
const HAS_ALNUM = /[\p{L}\p{N}]/u;
const BLANK = /^\s*$/;

/** Words that end in a dot but do not end a sentence (lowercased, with the dot). */
const ABBREVIATIONS = new Set([
  "e.g.", "i.e.", "etc.", "vs.", "mr.", "mrs.", "ms.", "dr.", "no.", "st.", "approx.", "cf.", "fig.", "inc.", "ltd.", "jr.", "sr.",
]);

type Line = { body: string; eol: string };

function toLines(text: string): Line[] {
  const raw = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  return raw.map((l) => {
    const m = l.match(/\r?\n$/);
    const eol = m ? m[0] : "";
    return { body: l.slice(0, l.length - eol.length), eol };
  });
}

/** Moves leading/trailing whitespace of `s` into separators; empty core becomes a separator. */
function emit(out: Piece[], s: string, kind: SegmentKind) {
  const lead = s.match(/^\s*/)![0];
  if (lead.length === s.length) {
    if (s) out.push({ sep: s });
    return;
  }
  const trail = s.match(/\s*$/)![0];
  if (lead) out.push({ sep: lead });
  out.push({ content: s.slice(lead.length, s.length - trail.length), kind });
  if (trail) out.push({ sep: trail });
}

function isFenceClose(body: string, fence: string): boolean {
  const ch = fence[0] === "`" ? "`" : "~";
  const re = new RegExp(`^ {0,3}\\${ch}{${fence.length},}\\s*$`);
  return re.test(body);
}

function isBlockStart(line: Line): boolean {
  const b = line.body;
  return (
    BLANK.test(b) ||
    FENCE_OPEN.test(b) ||
    !HAS_ALNUM.test(b) ||
    TABLE_ROW.test(b) ||
    HEADING.test(b) ||
    LIST_ITEM.test(b) ||
    BLOCKQUOTE.test(b)
  );
}

/** Joins lines[from..to] (inclusive) as raw text, without the last line's EOL. */
function rawBlock(lines: Line[], from: number, to: number): { text: string; eol: string } {
  let text = "";
  for (let k = from; k < to; k++) text += lines[k].body + lines[k].eol;
  return { text: text + lines[to].body, eol: lines[to].eol };
}

/** Splits paragraph text into sentence pieces. */
function emitSentences(out: Piece[], text: string) {
  const boundary = /[.!?]+["'\u201d\u2019)\]]*(\s+)/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text)) !== null) {
    const end = m.index + m[0].length - m[1].length; // end of punctuation
    const next = text[m.index + m[0].length];
    if (next === undefined) break; // trailing whitespace only: handled by emit()
    if (/\p{Ll}/u.test(next)) continue; // "approx. ten": next word is lowercase
    const before = text.slice(start, end);
    const lastWord = before.match(/\S+$/)?.[0] ?? "";
    if (ABBREVIATIONS.has(lastWord.toLowerCase().replace(/["'\u201d\u2019)\]]+$/, ""))) continue;
    if (/^\p{Lu}\.$/u.test(lastWord)) continue; // initials: "J. Smith"
    emit(out, text.slice(start, end), "sentence");
    out.push({ sep: m[1] });
    start = end + m[1].length;
  }
  emit(out, text.slice(start), "sentence");
}

function scan(text: string): Piece[] {
  const lines = toLines(text);
  const out: Piece[] = [];
  let i = 0;

  // Front matter: "---" on the first line up to the next "---" line.
  // Must look like YAML (first inner line is `key:`) so a leading "---" rule is not mistaken
  // for front matter, and must not contain a code fence.
  if (lines.length > 2 && lines[0].body.trim() === "---" && /^[A-Za-z_][\w-]*\s*:/.test(lines[1].body)) {
    const close = lines.findIndex((l, k) => k > 0 && l.body.trim() === "---");
    const hasFence = lines.slice(1, close).some((l) => FENCE_OPEN.test(l.body));
    if (close > 0 && !hasFence) {
      const { text: block, eol } = rawBlock(lines, 0, close);
      out.push({ content: block, kind: "verbatim" });
      if (eol) out.push({ sep: eol });
      i = close + 1;
    }
  }

  while (i < lines.length) {
    const line = lines[i];
    const b = line.body;

    const fence = b.match(FENCE_OPEN);
    if (fence) {
      let close = lines.length - 1;
      for (let k = i + 1; k < lines.length; k++) {
        if (isFenceClose(lines[k].body, fence[1])) {
          close = k;
          break;
        }
      }
      const { text: block, eol } = rawBlock(lines, i, close);
      emit(out, block, "verbatim");
      if (eol) out.push({ sep: eol });
      i = close + 1;
      continue;
    }

    if (BLANK.test(b)) {
      out.push({ sep: b + line.eol });
      i++;
      continue;
    }

    if (!HAS_ALNUM.test(b) || TABLE_ROW.test(b)) {
      emit(out, b, "verbatim");
      if (line.eol) out.push({ sep: line.eol });
      i++;
      continue;
    }

    const heading = b.match(HEADING);
    if (heading) {
      out.push({ sep: heading[1] });
      emit(out, heading[2], "heading");
      if (line.eol) out.push({ sep: line.eol });
      i++;
      continue;
    }

    const item = b.match(LIST_ITEM);
    if (item) {
      // Continuation: following indented, non-blank lines that do not start a new block.
      let end = i;
      while (
        end + 1 < lines.length &&
        /^\s+\S/.test(lines[end + 1].body) &&
        !isBlockStart(lines[end + 1])
      ) {
        end++;
      }
      out.push({ sep: item[1] });
      const rest = { ...lines[i], body: item[2] };
      const { text: block, eol } = rawBlock([rest, ...lines.slice(i + 1, end + 1)], 0, end - i);
      emit(out, block, "list");
      if (eol) out.push({ sep: eol });
      i = end + 1;
      continue;
    }

    const quote = b.match(BLOCKQUOTE);
    if (quote) {
      out.push({ sep: quote[1] });
      emitSentences(out, quote[2]);
      if (line.eol) out.push({ sep: line.eol });
      i++;
      continue;
    }

    // Paragraph: consecutive lines until a blank line or another block starts.
    let end = i;
    while (end + 1 < lines.length && !isBlockStart(lines[end + 1])) end++;
    const { text: block, eol } = rawBlock(lines, i, end);
    emitSentences(out, block);
    if (eol) out.push({ sep: eol });
    i = end + 1;
  }
  return out;
}

export function split(text: string): SplitResult {
  const segments: Segment[] = [];
  let pending = "";
  for (const piece of scan(text)) {
    if ("sep" in piece) {
      pending += piece.sep;
    } else {
      segments.push({ id: segments.length + 1, text: piece.content, kind: piece.kind, prefix: pending });
      pending = "";
    }
  }
  return { segments, trailing: pending };
}

/** Rebuilds text from segments, optionally replacing each segment's text. */
export function join(
  segments: Pick<Segment, "id" | "prefix" | "text">[],
  trailing: string,
  textFor: (s: Pick<Segment, "id" | "prefix" | "text">) => string = (s) => s.text,
): string {
  let out = "";
  for (const s of segments) out += s.prefix + textFor(s);
  return out + trailing;
}

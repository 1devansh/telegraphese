// Local, rule-based telegraph-style compressor. Pure, deterministic and browser-safe.
// It only deletes filler and swaps wordy phrases for short ones, outside protected spans
// (code, quotes, URLs, paths, emails, placeholders, numbers with units). Negations, modals and
// quantifiers are never touched; see RULE_WORDS in invariants.ts.

import type { Segment } from "../types";
import { protectedSpans } from "./invariants";

type Rule = [RegExp, string];

/** Single filler words, removed first so phrase rules see "it is important that". */
const FILLER: Rule[] = [
  [/\b(?:please|kindly|just|really|very|basically|actually|simply|quite)\b,?/gi, ""],
  [/\brather\b(?!\s+than)/gi, ""],
  [/\bof\s+course\b,?/gi, ""],
];

/** Builds a case-insensitive whole-phrase rule; any run of whitespace matches a space. */
const phrase = (p: string, to: string): Rule => [new RegExp(`\\b${p.replace(/ /g, "\\s+")}\\b`, "gi"), to];

/** Wordy phrases, longest first. "and" / "or" survive every rule; only "as well as" adds one. */
const PHRASES: Rule[] = [
  phrase("due to the fact that", "because"),
  phrase("at this point in time", "now"),
  phrase("for the purpose of", "for"),
  phrase("in the event that", "if"),
  phrase("with (?:regard|respect) to", "about"),
  phrase("prior to", "before"),
  phrase("in order to", "to"),
  phrase("as well as", "and"),
  phrase("(?:a lot of|lots of)", "many"),
  phrase("(?:is|are) able to", "can"),
  phrase("(?:is|are) going to", "will"),
  phrase("a great deal", "much"),
  phrase("(?:I|we) would like you to", ""),
  phrase("(?:I|we) (?:want|need) you to", ""),
  // Keeps the modal: "you should make sure to check" -> "should check".
  phrase("you should make sure to", "should"),
  phrase("make sure (?:that )?you", ""),
  phrase("(?:be|make) sure to", ""),
  phrase("it is important (?:to note )?that", ""),
  phrase("keep in mind that", ""),
  phrase("remember that", ""),
  phrase("note that", ""),
  phrase("feel free to", ""),
  phrase("your (?:job|task|goal|role) is to", ""),
  phrase("the thing is(?: that)?", ""),
  // "try to" only before a verb: not before an article, determiner or pronoun.
  [/\btry\s+to\s+(?!(?:the|a|an|this|that|these|those|my|your|our|their|his|her|its|me|you|him|them|us|it)\b)/gi, ""],
];

/** "that" after a reporting verb, before a pronoun or "the". Runs before articles are dropped. */
const THAT: Rule = [
  /\b(say|says|said|ensure|ensures|note|notes|make\s+sure)\s+that\s+(?=(?:i|you|he|she|it|we|they|this|these|those|the)\b)/gi,
  "$1 ",
];

const ARTICLES: Rule = [/\b(?:a|an|the)\s+/gi, ""];

const CLEANUP: Rule[] = [
  [/[ \t]{2,}/g, " "],
  [/[ \t]+([,.;:!?)\]])/g, "$1"],
  [/([(\[])[ \t]+/g, "$1"],
  [/([,;:])(?:[ \t]*[,;:])+/g, "$1"],
  [/,([.!?])/g, "$1"],
  [/^[ \t]*[,;:]+[ \t]*/, ""],
  [/[ \t]+\n/g, "\n"],
  [/\n[ \t]*[,;:]+[ \t]*/g, "\n"],
];

/** Placeholders for protected spans: one private-use character each, never a word character. */
const PLACEHOLDER_BASE = 0xe100;
const PRIVATE_USE = /[\ue000-\uf8ff]/;

function applyRules(s: string, rules: Rule[]): string {
  return rules.reduce((acc, [re, to]) => acc.replace(re, (m, ...groups) => matchCase(m, expand(to, groups))), s);
}

function expand(to: string, groups: unknown[]): string {
  return to.replace(/\$(\d)/g, (_, n: string) => String(groups[Number(n) - 1] ?? ""));
}

/** A capitalised match keeps a capitalised replacement ("In order to" -> "To"). */
function matchCase(match: string, to: string): string {
  if (!to || !/^\p{Lu}/u.test(match)) return to;
  return to[0].toUpperCase() + to.slice(1);
}

export function compressText(text: string): string {
  if (PRIVATE_USE.test(text)) return text;
  const spans = protectedSpans(text);
  const kept: string[] = [];
  let masked = "";
  let at = 0;
  for (const sp of spans) {
    masked += text.slice(at, sp.start) + String.fromCharCode(PLACEHOLDER_BASE + kept.length);
    kept.push(text.slice(sp.start, sp.end));
    at = sp.end;
  }
  masked += text.slice(at);

  let out = applyRules(masked, FILLER);
  out = applyRules(out, PHRASES);
  out = applyRules(out, [THAT, ARTICLES]);
  out = applyRules(out, CLEANUP).trim();

  if (!/[\p{L}\p{N}\ue100-\uf8ff]/u.test(out)) return text;

  const firstOrig = text.match(/\p{L}/u)?.[0];
  if (firstOrig && /\p{Lu}/u.test(firstOrig) && /^\p{Ll}/u.test(out)) out = out[0].toUpperCase() + out.slice(1);

  return out.replace(/[\ue100-\uf8ff]/g, (c) => kept[c.charCodeAt(0) - PLACEHOLDER_BASE]);
}

/** Compressed text for every segment id. Verbatim segments come back unchanged. */
export function compressRules(segments: Segment[]): Map<number, string> {
  return new Map(segments.map((s) => [s.id, s.kind === "verbatim" ? s.text : compressText(s.text)]));
}

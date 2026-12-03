import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { join, split } from "../lib/sentences";

const texts = (s: string) => split(s).segments.map((x) => x.text);
const kinds = (s: string) => split(s).segments.map((x) => `${x.kind}:${x.text}`);

describe("split: rules", () => {
  it("splits sentences and keeps whitespace in prefixes", () => {
    const r = split("Hello there. How are you?  Fine!\n");
    expect(r.segments.map((s) => [s.prefix, s.text])).toEqual([
      ["", "Hello there."],
      [" ", "How are you?"],
      ["  ", "Fine!"],
    ]);
    expect(r.trailing).toBe("\n");
  });

  it("does not split on abbreviations, initials, paths, decimals or lowercase continuations", () => {
    expect(texts("Use e.g. npm here. Ask Dr. Smith and J. Doe. Edit lib/llm.ts now.")).toEqual([
      "Use e.g. npm here.",
      "Ask Dr. Smith and J. Doe.",
      "Edit lib/llm.ts now.",
    ]);
    expect(texts("Version 3.5 is out. It costs approx. ten dollars.")).toEqual([
      "Version 3.5 is out.",
      "It costs approx. ten dollars.",
    ]);
  });

  it("keeps a fenced code block whole and verbatim", () => {
    const input = "Run this:\n\n```ts\nconst a = 1. \n\nfoo();\n```\nDone.";
    expect(kinds(input)).toEqual(["sentence:Run this:", "verbatim:```ts\nconst a = 1. \n\nfoo();\n```", "sentence:Done."]);
  });

  it("treats an unclosed fence as running to the end", () => {
    expect(kinds("Intro.\n~~~\ncode. More code.")).toEqual(["sentence:Intro.", "verbatim:~~~\ncode. More code."]);
  });

  it("keeps YAML front matter as one verbatim segment", () => {
    const input = "---\ninclusion: always\n---\n\n# Title\nBody text.";
    expect(kinds(input)).toEqual(["verbatim:---\ninclusion: always\n---", "heading:Title", "sentence:Body text."]);
  });

  it("puts heading hashes and list markers in the prefix", () => {
    const r = split("## Rules\n- Must use npm. Always.\n  continued line\n1. Second item\n");
    expect(r.segments.map((s) => [s.kind, s.prefix, s.text])).toEqual([
      ["heading", "## ", "Rules"],
      ["list", "\n- ", "Must use npm. Always.\n  continued line"],
      ["list", "\n1. ", "Second item"],
    ]);
  });

  it("keeps table rows and rule lines verbatim, and handles blockquotes", () => {
    expect(kinds("| a | b |\n|---|---|\n---\n> Quoted. Two.")).toEqual([
      "verbatim:| a | b |",
      "verbatim:|---|---|",
      "verbatim:---",
      "sentence:Quoted.",
      "sentence:Two.",
    ]);
  });

  it("handles CRLF and empty input", () => {
    const input = "One.\r\nTwo.\r\n\r\n- three\r\n";
    expect(join(split(input).segments, split(input).trailing)).toBe(input);
    expect(texts(input)).toEqual(["One.", "Two.", "three"]);
    expect(split("")).toEqual({ segments: [], trailing: "" });
    expect(split("  \n ")).toEqual({ segments: [], trailing: "  \n " });
  });

  it("join can substitute text per segment", () => {
    const r = split("# A\nBee. Cee.");
    expect(join(r.segments, r.trailing, (s) => s.text.toUpperCase() + "!")).toBe("# A!\nBEE.! CEE.!");
  });
});

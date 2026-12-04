import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  classifyPress,
  DASH_MS,
  decodeTiming,
  fromMorse,
  keySteps,
  LETTER_GAP_MS,
  readKeying,
  toMorse,
  WORD_GAP_MS,
  type KeyPress,
} from "../../lib/client/morse";

describe("toMorse", () => {
  it("encodes SOS", () => {
    expect(toMorse("SOS")).toBe("... --- ...");
  });

  it("covers every letter", () => {
    expect(toMorse("ABCDEFGHIJKLM")).toBe(".- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. --");
    expect(toMorse("NOPQRSTUVWXYZ")).toBe("-. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --..");
  });

  it("covers every digit", () => {
    expect(toMorse("0123456789")).toBe("----- .---- ..--- ...-- ....- ..... -.... --... ---.. ----.");
  });

  it("covers punctuation . , ? / -", () => {
    expect(toMorse(".,?/-")).toBe(".-.-.- --..-- ..--.. -..-. -....-");
  });

  it("is case-insensitive and separates words with a slash", () => {
    expect(toMorse("send stop")).toBe("... . -. -.. / ... - --- .--.");
    expect(toMorse("  A   B\nC ")).toBe(".- / -... / -.-.");
  });

  it("drops unknown characters and words left empty", () => {
    expect(toMorse("S!O@S")).toBe("... --- ...");
    expect(toMorse("A ** B")).toBe(".- / -...");
    expect(toMorse("")).toBe("");
    expect(toMorse("!!!")).toBe("");
  });
});

describe("keySteps", () => {
  const down = (units: number) => ({ down: true, units });
  const up = (units: number) => ({ down: false, units });

  it("times a single letter", () => {
    expect(keySteps("A")).toEqual([down(1), up(1), down(3)]);
  });

  it("uses 3 units between letters and 7 between words", () => {
    expect(keySteps("ET")).toEqual([down(1), up(3), down(3)]);
    expect(keySteps("E T")).toEqual([down(1), up(7), down(3)]);
  });

  it("has no leading or trailing gap and is empty for nothing", () => {
    const steps = keySteps("SOS STOP");
    expect(steps[0]?.down).toBe(true);
    expect(steps.at(-1)?.down).toBe(true);
    expect(keySteps("")).toEqual([]);
    expect(keySteps("#")).toEqual([]);
  });

  it("matches the toMorse marks", () => {
    const text = "HELLO, WORLD 42?";
    const marks = toMorse(text).replace(/[ /]/g, "");
    const downs = keySteps(text).filter((s) => s.down);
    expect(downs.map((s) => (s.units === 3 ? "-" : ".")).join("")).toBe(marks);
  });
});

/** Presses for a toMorse string: dot 100ms, dash 400ms; gaps 150ms in a letter, 1s between letters, 2.5s between words. */
function pressesFor(code: string, start = 0): KeyPress[] {
  const out: KeyPress[] = [];
  let t = start;
  let gap = 0;
  for (const ch of code) {
    if (ch === "." || ch === "-") {
      t += gap;
      const len = ch === "." ? 100 : 400;
      out.push({ down: t, up: t + len });
      t += len;
      gap = 150;
    } else if (ch === " ") gap = Math.max(gap, 1000);
    else if (ch === "/") gap = 2500;
  }
  return out;
}

describe("fromMorse", () => {
  it("decodes single letter codes", () => {
    expect(fromMorse(".-")).toBe("A");
    expect(fromMorse("...")).toBe("S");
    expect(fromMorse("-----")).toBe("0");
    expect(fromMorse("..--..")).toBe("?");
  });

  it("returns null for unknown or empty codes", () => {
    expect(fromMorse("")).toBeNull();
    expect(fromMorse("........")).toBeNull();
    expect(fromMorse("constructor")).toBeNull();
  });

  it("inverts toMorse for every single character", () => {
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/-") {
      expect(fromMorse(toMorse(ch))).toBe(ch);
    }
  });
});

describe("classifyPress", () => {
  it("splits dots from dashes at DASH_MS", () => {
    expect(classifyPress(0)).toBe(".");
    expect(classifyPress(120)).toBe(".");
    expect(classifyPress(DASH_MS - 1)).toBe(".");
    expect(classifyPress(DASH_MS)).toBe("-");
    expect(classifyPress(900)).toBe("-");
  });
});

describe("decodeTiming / readKeying", () => {
  it("decodes SOS", () => {
    expect(decodeTiming(pressesFor(toMorse("SOS")))).toBe("SOS");
  });

  it("separates words on long gaps", () => {
    expect(decodeTiming(pressesFor(toMorse("HI THERE")))).toBe("HI THERE");
  });

  it("is empty for no presses", () => {
    expect(readKeying([])).toEqual({ text: "", pending: "" });
  });

  it("writes ? for unknown codes", () => {
    expect(decodeTiming(pressesFor("........ .-"))).toBe("?A");
  });

  it("keeps the last letter pending until the letter gap passes", () => {
    const presses = pressesFor(toMorse("HI"));
    const lastUp = presses.at(-1)!.up;
    expect(readKeying(presses, lastUp + 100)).toEqual({ text: "H", pending: ".." });
    expect(readKeying(presses, lastUp + LETTER_GAP_MS + 1)).toEqual({ text: "HI", pending: "" });
  });

  it("ends a letter only after LETTER_GAP_MS and a word only after WORD_GAP_MS", () => {
    const at = (gap: number): KeyPress[] => [
      { down: 0, up: 100 },
      { down: 100 + gap, up: 200 + gap },
    ];
    expect(decodeTiming(at(LETTER_GAP_MS))).toBe("I");
    expect(decodeTiming(at(LETTER_GAP_MS + 1))).toBe("EE");
    expect(decodeTiming(at(WORD_GAP_MS))).toBe("EE");
    expect(decodeTiming(at(WORD_GAP_MS + 1))).toBe("E E");
  });

  it("round-trips any text of letters and digits", () => {
    const word = fc.stringMatching(/^[A-Z0-9]{1,6}$/);
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 5 }), (words) => {
        const text = words.join(" ");
        expect(decodeTiming(pressesFor(toMorse(text), 5000))).toBe(text);
      }),
    );
  });
});
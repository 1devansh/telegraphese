import { describe, expect, it } from "vitest";
import { keySteps, toMorse } from "../../lib/client/morse";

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

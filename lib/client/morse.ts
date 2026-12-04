/** International Morse code helpers. Pure; safe in the browser, Node and tests. */

const CODE: Readonly<Record<string, string>> = {
  A: ".-",
  B: "-...",
  C: "-.-.",
  D: "-..",
  E: ".",
  F: "..-.",
  G: "--.",
  H: "....",
  I: "..",
  J: ".---",
  K: "-.-",
  L: ".-..",
  M: "--",
  N: "-.",
  O: "---",
  P: ".--.",
  Q: "--.-",
  R: ".-.",
  S: "...",
  T: "-",
  U: "..-",
  V: "...-",
  W: ".--",
  X: "-..-",
  Y: "-.--",
  Z: "--..",
  "0": "-----",
  "1": ".----",
  "2": "..---",
  "3": "...--",
  "4": "....-",
  "5": ".....",
  "6": "-....",
  "7": "--...",
  "8": "---..",
  "9": "----.",
  ".": ".-.-.-",
  ",": "--..--",
  "?": "..--..",
  "/": "-..-.",
  "-": "-....-",
};

const LETTERS: ReadonlyMap<string, string> = new Map(Object.entries(CODE).map(([ch, code]) => [code, ch]));

/** The character for one Morse code (".-" -> "A"); null for an unknown or empty code. */
export function fromMorse(code: string): string | null {
  return LETTERS.get(code) ?? null;
}

/** Hand keying thresholds, in milliseconds. */
export const DASH_MS = 220;
export const LETTER_GAP_MS = 700;
export const WORD_GAP_MS = 1800;

/** A press shorter than DASH_MS is a dot, anything longer a dash. */
export function classifyPress(ms: number): "." | "-" {
  return ms < DASH_MS ? "." : "-";
}

/** One key press: down and up times in milliseconds. */
export type KeyPress = { down: number; up: number };

export type Keying = {
  /** Completed letters; words separated by one space; "?" for an unknown code. */
  text: string;
  /** Marks of the letter still being keyed ("" when none). */
  pending: string;
};

/**
 * Reads hand-keyed presses (in time order). A gap longer than LETTER_GAP_MS ends a letter,
 * longer than WORD_GAP_MS ends a word. The last letter counts as complete once `now` is more
 * than LETTER_GAP_MS after its last release; by default (now = Infinity) it always does.
 */
export function readKeying(presses: readonly KeyPress[], now = Infinity): Keying {
  let text = "";
  let code = "";
  const flush = () => {
    if (code) text += fromMorse(code) ?? "?";
    code = "";
  };
  let prevUp: number | null = null;
  for (const p of presses) {
    if (prevUp !== null) {
      const gap = p.down - prevUp;
      if (gap > LETTER_GAP_MS) flush();
      if (gap > WORD_GAP_MS && text) text += " ";
    }
    code += classifyPress(p.up - p.down);
    prevUp = p.up;
  }
  if (prevUp !== null && now - prevUp > LETTER_GAP_MS) flush();
  return { text, pending: code };
}

/** Decodes a finished run of presses into text (see readKeying). */
export function decodeTiming(presses: readonly KeyPress[]): string {
  return readKeying(presses).text;
}

/** Morse codes per word, with unknown characters and empty words dropped. */
function encodeWords(text: string): string[][] {
  return text
    .toUpperCase()
    .split(/\s+/)
    .map((word) => [...word].map((ch) => CODE[ch]).filter((c): c is string => c !== undefined))
    .filter((letters) => letters.length > 0);
}

/** International Morse. Letters separated by " ", words by " / ". Unknown chars dropped. */
export function toMorse(text: string): string {
  return encodeWords(text)
    .map((letters) => letters.join(" "))
    .join(" / ");
}

export type KeyStep = { down: boolean; units: number };

/** Key timing in Morse units: dot=1 down, dash=3 down, gap in letter=1 up, between letters=3 up, between words=7 up. */
export function keySteps(text: string): KeyStep[] {
  const steps: KeyStep[] = [];
  encodeWords(text).forEach((letters, w) => {
    if (w > 0) steps.push({ down: false, units: 7 });
    letters.forEach((code, l) => {
      if (l > 0) steps.push({ down: false, units: 3 });
      [...code].forEach((mark, m) => {
        if (m > 0) steps.push({ down: false, units: 1 });
        steps.push({ down: true, units: mark === "-" ? 3 : 1 });
      });
    });
  });
  return steps;
}

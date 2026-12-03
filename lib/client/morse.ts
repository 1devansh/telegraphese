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

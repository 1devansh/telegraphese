import { Fragment, type CSSProperties } from "react";

type Tag = "h1" | "h2" | "h3" | "p";

type Props = {
  as?: Tag;
  /** Full text. A "\n" forces a line break. */
  text: string;
  id?: string;
  className?: string;
  /** Words (exact tokens, punctuation included) to set in the italic accent. */
  italicWords?: string[];
  /** Classes for accent words. */
  accentClassName?: string;
};

/**
 * A heading split into masked words for GSAP (`.split-word`). Screen readers get the
 * unsplit text from an sr-only span; the split copy is aria-hidden.
 */
export function SplitWords({ as: Tag = "h2", text, id, className, italicWords = [], accentClassName = "italic" }: Props) {
  const lines = text.split("\n").map((line) => line.split(/\s+/).filter(Boolean));
  const accent = new Set(italicWords);
  // Running word index across lines, exposed as `--i` for CSS staggers.
  const offsets = lines.map((_, l) => lines.slice(0, l).reduce((n, ws) => n + ws.length, 0));
  return (
    <Tag id={id} className={className}>
      <span className="sr-only">{text.replace(/\s*\n\s*/g, " ")}</span>
      <span aria-hidden="true">
        {lines.map((words, l) => (
          <Fragment key={l}>
            {l > 0 && <br />}
            {words.map((word, w) => (
              <Fragment key={w}>
                {w > 0 && " "}
                <span className="split-mask">
                  <span
                    className={`split-word${accent.has(word) ? ` ${accentClassName}` : ""}`}
                    style={{ "--i": (offsets[l] ?? 0) + w } as CSSProperties}
                  >
                    {word}
                  </span>
                </span>
              </Fragment>
            ))}
          </Fragment>
        ))}
      </span>
    </Tag>
  );
}

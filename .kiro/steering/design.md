---
inclusion: fileMatch
fileMatchPattern: ["components/**/*.tsx", "components/**/*.css", "app/**/*.tsx", "app/globals.css"]
---

# Design: "The Midnight Wire"

Loaded whenever a UI file is in context. Every visual change follows this file.

## The rule behind every effect
The design is extravagant on purpose: the site should be memorable. The product rule "no
decoration without function" still holds in this form: **every effect tells the pipeline's
story.** The pipeline is a telegraph wire. Your prompt goes down the wire as current, is read
back at the far station, audited and receipted.

| Effect | Means |
|---|---|
| the wire | the pipeline |
| a pulse travelling the wire | a message in flight (a stage event) |
| a station lighting up | that stage is working / done |
| the stamp | the receipt |
| paper (blank, tape, slips, receipt) | something the office printed |

If an effect maps to none of these, it does not ship.

## Visual thesis
A haunted 1800s telegraph office at the witching hour: walnut desks, brass instruments and aged
paper, lit by flickering gas amber. Electricity is a ghostly **spectral cyan** current, the one
cold colour in a warm world. It appears only on things that are live: pulses on the wire, the
active pipeline station, the send button's charge, focus rings.

## Colour tokens (Tailwind v4 `@theme` in `app/globals.css`)
| token | hex | use |
|---|---|---|
| night | #0b0907 | page background |
| soot | #14100c | raised dark surfaces |
| walnut | #1f1610 | desk panels |
| walnut-edge | #3a2b1e | hairlines on dark |
| brass | #c9a24a | metal, rules, small-caps labels on dark |
| gas | #f0b35e | warm highlight, lamp glow |
| cream | #efe3c6 | primary text on dark |
| cream-dim | #b9a684 | secondary text on dark (keep >= 4.5:1 on night) |
| paper | #f3e9cf | paper forms |
| paper-deep | #e6d6ad | paper shading, inputs |
| ink | #24190f | text on paper |
| ink-soft | #5a4632 | secondary text on paper |
| rule | #cdb98f | ruled lines on paper |
| stamp | #b3321f | rubber stamp, send button, line faults |
| spectral | #7ef2e0 | live current, sparingly |
| spectral-deep | #1f8f86 | spectral on paper (contrast) |

Verdict tokens never change: safe #2c6337 / #d6e4c5, risky #774c05 / #f2dea4,
lost #8c291d / #f0c8bd. A verdict is always also written as text.

## Type (next/font, CSS variables on `<html>`)
- **Fraunces** (`font-display`, `font-serif`): headlines (hero at clamp(3.5rem, 10vw, 10rem),
  leading 0.9, italic accent words) and body text at text optical size.
- **Special Elite** (`font-type`): only for text a machine prints: telegram, tape, slips,
  receipt.
- **IBM Plex Mono** (`font-mono`): small uppercase labels, 0.18em tracking: station names,
  counters, eyebrows.

## Motion
- GSAP + ScrollTrigger for choreography, created inside `useGSAP` scoped to the section ref.
- Lenis is the only smooth-scroll engine (`components/site/SmoothScroll.tsx`). Never create a
  second instance; anchor links use `scrollToId`.
- Every inner scroll pane (textarea, tape, slips, audit, final message) carries
  `data-lenis-prevent`.
- No manual `ScrollTrigger.refresh()` inside section components: SmoothScroll refreshes after
  fonts load, and a refresh inside a pinned section can loop and freeze the page.
- Entrances: `expo.out` / `cubic-bezier(0.16,1,0.3,1)`, 0.6-1.2s. Headings reveal word by word
  with `SplitWords` (real text in an `sr-only` span, split words `aria-hidden`).
- Hover and focus states stay in CSS.

## The 3D hero (`components/hero/`)
- Lazy-loaded client-side (`next/dynamic`, `ssr: false`) behind a static CSS poster.
- Renders nothing under reduced motion, without WebGL or after context loss; the poster stays.
- Stops rendering offscreen and in hidden tabs (`frameloop="never"`); DPR capped at 1.5.
- Keep shadow-casting lights to the one that is on screen (the banker's lamp).

## Accessibility (mandatory)
- Colour is never the only signal; visible focus on every control.
- `prefers-reduced-motion`: no Lenis, no pin, no scrub, no 3D; final states rendered at once
  (count-ups show the final number).
- Body text >= 4.5:1 contrast on its surface.
- Sound is off by default and never autoplays.

## Avoid
- Side-stripe accent borders, gradient text, glass panels, generic gradient blobs.
- New image or font files, or network assets at runtime (fonts come from next/font only).

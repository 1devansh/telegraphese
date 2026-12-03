---
inclusion: always
---

# Tech stack and rules

## Stack
- **Next.js (App Router) + TypeScript**, deployed on **Vercel**.
- Styling: Tailwind CSS v4. Fonts: Fraunces (display and body), Special Elite (machine-printed
  text) and IBM Plex Mono (labels). Motion: GSAP + ScrollTrigger with Lenis smooth scroll (Lenis
  is off under reduced motion). The hero is a react-three-fiber scene (three, drei,
  postprocessing), lazy-loaded client-side, with a static CSS poster as the fallback.
- LLM: **Anthropic TypeScript SDK** (`@anthropic-ai/sdk`). Never call the API with raw `fetch`.
- Tests: **Vitest** + **fast-check** (property-based tests).
- MCP server: `@modelcontextprotocol/sdk`, stdio transport, in `packages/mcp` or `mcp/`.
- Package manager: npm.

## Model use
- Default model: `claude-opus-5-5`, set via `TELEGRAPHESE_MODEL` so it can be changed
  without code edits. Use only exact model IDs; never add date suffixes.
- Opus 5.5 always thinks; control cost with `output_config: { effort: "low" }` for compress
  and read-back, `"medium"` for the audit judge. Do not send `thinking: {type: "disabled"}`
  or `budget_tokens` (both return 400).
- Do not use assistant-message prefill (returns 400). Get JSON from the judge with structured
  outputs (`output_config.format` with a JSON schema) or `client.messages.parse()`.
- Always check `stop_reason` before reading content (handle `refusal` and `max_tokens`).
- **Count tokens with `client.messages.countTokens()`**, never tiktoken or character
  estimates, so savings match what Claude actually bills.
- Prices live in one config file (`lib/pricing.ts`) with the model ID, input $/1M and output $/1M.
  Current price (Nov 2026): `claude-opus-5-5` = **$4 input / $20 output per 1M tokens**.
- Use the SDK's server-side refusal fallback so a refusal doesn't break the public demo:
  beta `server-side-fallback-2026-07-01` with `fallbacks: "default"`.
- The read-back call must **not** see the original text.

## Pipeline data shape (everything is aligned by segment id)
```ts
type Segment   = { id: number; text: string };        // from the deterministic splitter
type Compressed = { id: number; compressed: string }; // compress output (structured JSON)
type Decoded   = { id: number; decoded: string };     // read-back output (structured JSON)
type Verdict   = { id: number; label: "SAFE" | "RISKY" | "LOST"; reason: string };
```
Restore picks `compressed[id]` only when the verdict is SAFE **and** it has fewer tokens than
`original[id]`; otherwise it keeps `original[id]`. So final tokens ≤ original tokens, always.

## Provider
- Anthropic API first. Keep LLM calls behind a small interface (`lib/llm.ts`) so Amazon
  Bedrock can be added later, but do not build Bedrock now.

## Safety and limits (the live demo is public)
- Cap input at ~12,000 characters; return a friendly error above it.
- Simple per-IP rate limit on API routes.
- API key only on the server (`ANTHROPIC_API_KEY`); never sent to the browser.
- If no key is set or the limit is hit, the UI falls back to precomputed fixture results
  and says so clearly.

## Code rules
- Keep the pipeline pure where possible: `compress`, `readBack`, `audit`, `restore` and
  `receipt` are separate functions with typed inputs and outputs.
- Sentence splitting is deterministic code, not an LLM call.
- No secrets in the repo. `.env.example` holds placeholders only.
- Accessibility: colour is never the only signal; respect `prefers-reduced-motion`;
  sound is off by default and never autoplays.
- Every inner scroll pane carries `data-lenis-prevent`; no manual
  `ScrollTrigger.refresh()` inside section components.

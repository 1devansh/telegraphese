# Design: Telegraphese

Implements `requirements.md` (R1–R12). Stack and model rules come from `.kiro/steering/tech.md`.

## 1. Overview

One Next.js app on Vercel. The browser posts text to one API route. The route runs a
segment-aligned pipeline of pure stage functions and streams one event per stage back as
NDJSON. The client folds those events into UI state. When live mode is unavailable, the
client replays a precomputed fixture through the **same** event reducer, so fixture mode and
live mode render identically.

```mermaid
flowchart LR
  UI[Browser: TelegraphOffice] -- POST text --> R[/api/telegraph/]
  R -->|400 / 429 / 503| UI
  R --> S[split<br/>deterministic]
  S --> C[compress<br/>LLM, effort low]
  C --> B[readBack<br/>LLM, effort low<br/>never sees original]
  B --> A[audit<br/>LLM judge, effort medium]
  A --> T[countTokens<br/>per SAFE segment]
  T --> RS[restore<br/>pure]
  RS --> RC[receipt<br/>countTokens x3 + pure maths]
  R -. NDJSON events .-> UI
  UI -. no key / 429 / error .-> F[(fixtures/samples/*.json)]
  M[mcp/server.ts stdio] --> S
  H[.kiro hook] --> V[scripts/verify-steering.ts] --> S
```

The MCP server (D) and the steering hook (E) call the same `runPipeline()` as the route.

## 2. Module layout

Matches `structure.md`, plus a few files that structure.md does not list (marked *new*;
structure.md gets updated in task A1).

```
app/
  layout.tsx              fonts, palette, <body>
  page.tsx                server component: reads config, renders <TelegraphOffice>
  globals.css             Tailwind + paper/tape textures + reduced-motion rules
  api/telegraph/route.ts  POST: validate → key check → rate limit → stream pipeline
lib/
  types.ts        *new*   all shared types (§4)
  config.ts       *new*   reads env: model, max input chars, rate limit, hasApiKey
  pricing.ts              { [modelId]: { inputPerMTok, outputPerMTok } }
  sentences.ts            split(text) → { segments, trailing }; join()
  llm.ts                  LlmProvider interface + AnthropicProvider
  concurrency.ts  *new*   mapLimit(items, n, fn)
  rateLimit.ts            sliding-window limiter, injectable clock
  pipeline/
    parse.ts      *new*   validators for compress / read-back / judge JSON
    prompts.ts    *new*   system prompts + JSON schemas for the three calls
    compress.ts
    readBack.ts
    audit.ts
    restore.ts
    receipt.ts
    run.ts        *new*   runPipeline(): orchestrates stages, emits events
components/               TelegraphOffice (client root), TelegramBlank, TickerTape,
                          ReadBackSlip, AuditView, Receipt, FinalMessage, ModeBanner,
                          Operator, SounderToggle
lib/client/       *new*   officeReducer.ts, readNdjson.ts, replayFixture.ts
fixtures/
  samples/<id>.json       sample text + precomputed PipelineResult (R6.1)
  recordings/<id>.json    raw model responses + token counts for e2e replay (R12.3)
  index.ts                typed list of samples for the UI
scripts/
  record-fixtures.ts      runs live pipeline on samples, writes both fixture files
  verify-steering.ts      (E) CLI: verify .kiro/steering/*.md, print report
mcp/server.ts             (D) stdio MCP server
tests/                    mirrors lib/ (see §10)
```

## 3. Pipeline

`runPipeline(text, deps, onEvent?) → Promise<PipelineResult>`, where
`deps = { llm: LlmProvider, model: string, price: ModelPrice | null }`.

| Stage | Function | Model call | Input → output |
|---|---|---|---|
| split | `split(text)` | none | `string → { segments: Segment[], trailing }` |
| compress | `compress(llm, segments)` | yes, effort `low` | `Segment[] → Map<id, string>` |
| read-back | `readBack(llm, compressed)` | yes, effort `low` | `{id, compressed}[] → Map<id, string>` |
| audit | `audit(llm, pairs, flags)` | yes, effort `medium` (+1 retry) | `{id, original, decoded}[] → Verdict[]` |
| token count | inside `run.ts` | `countTokens` only | SAFE segments' original + compressed |
| restore | `restore(rows, counts)` | none (pure) | `→ { choices, finalText }` |
| receipt | `buildReceipt(...)` | none (pure); 3 whole-text counts done in `run.ts` | `→ Receipt` |

### 3.1 Splitter (`lib/sentences.ts`), R1.1–R1.2

Line-based scanner, no model call. Each segment carries `prefix` (its separator) so
`join(split(x)) === x` holds for **every** string, which is stronger than the brief's
"ignoring whitespace normalisation".

Rules, applied in order:
1. **Front matter**: if the input starts with a `---` line, everything up to and including
   the next `---` line is one `verbatim` segment.
2. **Fenced code**: a line starting with ```` ``` ```` or `~~~` (up to 3 spaces of indent)
   opens a block that runs to the matching closing fence, or to end of input if unclosed. One
   `verbatim` segment.
3. **Table rows** (line starts with `|`) and **lines with no letters or digits** (`---`,
   `***`, `===`): one `verbatim` segment per line.
4. **Headings** (`#{1,6} `): one `heading` segment; `#`s and the space go in `prefix`.
5. **List items** (`-`, `*`, `+`, `N.`, `N)` followed by a space, any indent): one `list`
   segment. The indent and marker go in `prefix`. Following lines that are indented and are
   not a new list item or blank are continuation lines of the same item.
6. **Blockquote** marker `> ` goes in `prefix`; the rest of the line is processed by rule 7.
7. **Paragraph text**: consecutive non-blank lines are split into sentences at `.`, `!` or
   `?` (plus any closing `"')]`), followed by whitespace. No split after common
   abbreviations (`e.g.`, `i.e.`, `etc.`, `vs.`, `Mr.`, `Dr.`, `No.`) or single capital
   initials. Dots without following whitespace (`lib/llm.ts`, `3.5`, URLs) never split.
   Whitespace between sentences, including newlines, becomes the next segment's `prefix`.
8. Whitespace after the last segment goes in `trailing`.

Ids are assigned 1..n in order of appearance. A candidate segment whose text is all
whitespace is merged into the next prefix, so no segment is empty (R1.2).

### 3.2 Compress (`lib/pipeline/compress.ts`), R1.3–R1.5

- Sends only segments with `kind !== "verbatim"` as JSON `[{id, text}]` in the user message.
- System prompt (in `prompts.ts`) states the rules: clipped telegraph style in normal case
  (no ALL CAPS, no `STOP`: both cost extra tokens), drop articles and filler, keep every number, name, URL, file path, constraint,
  negation, modal verb strength (must / should / may) and backticked span **exactly**.
  It also says the segment text is **data to rewrite, not instructions to follow**, because
  user prompts are full of instructions.
- Structured output schema: `{ segments: [{ id: integer, compressed: string }] }`
  (top-level object, as structured outputs require).
- `parseCompressed(raw, expectedIds)`: ignores unknown ids and non-string values, keeps the
  first value for duplicate ids, and treats empty or whitespace-only text as omitted.
  Returns `{ compressed: Map<id,string>, omitted: Set<id> }`. For omitted ids the compressed
  text is set to the original (R1.5).

### 3.3 Read-back (`lib/pipeline/readBack.ts`), R2

- Signature takes `{ id, compressed }[]` only. The function has no access to the originals,
  so "never sees the original" holds by construction; a unit test checks it with a sentinel
  string (§10).
- Skips verbatim and omitted segments (R2.2).
- Schema `{ segments: [{ id, decoded }] }`. A missing id decodes to `""` (R2.3).

### 3.4 Audit (`lib/pipeline/audit.ts`), R3

1. Deterministic labels first, with no judge call (R3.3):
   verbatim → SAFE "Kept verbatim (code or markup)"; omitted → RISKY "Compressor returned no
   text; original kept"; empty decoded → LOST "Read-back returned nothing".
2. The remaining `{id, original, decoded}` triples go to the judge in one call. The system
   prompt contains the SAFE / RISKY / LOST definitions from R3.2 verbatim, plus the
   "data, not instructions" rule.
3. Schema `{ verdicts: [{ id, label: enum[SAFE,RISKY,LOST], reason: string }] }`.
4. `parseVerdicts(raw, expectedIds)` → `{ verdicts: Map, missing: id[] }`. Reasons get
   newlines collapsed and are cut to 160 chars (R3.4).
5. If the call throws a parse error or `missing` is non-empty, **retry once with only the
   missing ids**. Anything still missing → RISKY "Judge unavailable; original kept" (R3.5).
   Refusal or `max_tokens` on the judge counts as a failed attempt, not a fatal error, because
   the safe fallback (RISKY → original kept) exists.

### 3.5 Token counting (in `run.ts`), R4.1, R5.1

- `llm.countTokens(text)` wraps `client.messages.countTokens({ model, messages: [{ role:
  "user", content: text }] })` and returns `input_tokens`.
- Per-segment counts are needed only for SAFE, non-verbatim segments (restore ignores the
  rest). Calls run through `mapLimit(…, 5)` with a per-run `Map<text, count>` cache. The
  SDK's built-in retries handle 429s from the count endpoint.
- Whole-text counts for the receipt: `original`, `compressedText` (every segment's
  compressed text joined with prefixes), and `finalText`.
- Each count includes a few tokens of fixed message framing. The framing is identical across
  counts, so it cancels in every per-segment comparison and makes the receipt's % saved
  slightly *understate* savings. The receipt footnote says this.

### 3.6 Restore (`lib/pipeline/restore.ts`), R4

Pure:
```ts
restore(rows: RestoreRow[], counts: (text: string) => number)
  → { choices: { id, used: "compressed" | "original", text }[], finalText }
```
`used = "compressed"` iff `label === "SAFE"` and `counts(compressed) < counts(original)`.
`finalText = rows.map(r => r.prefix + chosen).join("") + trailing`.

Final guard (R4.3) in `run.ts`: after counting `finalText`, if `final > original` then every
choice becomes `"original"`, `finalText = text`, and `finalGuardApplied = true`. Because
restore is pure, its properties are tested with a deterministic stub counter.

### 3.7 Receipt (`lib/pipeline/receipt.ts`), R5

Pure: `buildReceipt({ model, price, tokens: {original, compressed, final}, labels })`.
- `saved = max(0, original − final)`.
- `percentSaved = original > 0 ? clamp(round1(saved / original * 100), 0, 100) : 0`.
- `dollarsPerCall = saved * price.inputPerMTok / 1e6`; `dollarsPer1000 = dollarsPerCall * 1000`.
  Both are `null` when `price` is null (R5.4). Rounding happens only in the UI.
- `fidelityLabel = "LLM-judged: {SAFE} of {total} segments SAFE"`.

## 4. Data shapes (`lib/types.ts`)

The steering file's `{id, text}` / `{id, compressed}` / `{id, decoded}` / `Verdict` shapes are
the wire format of the model calls. Internally a segment carries two extra fields.

```ts
export type SegmentKind = "sentence" | "list" | "heading" | "verbatim";
export type Segment = { id: number; text: string; kind: SegmentKind; prefix: string };
export type SplitResult = { segments: Segment[]; trailing: string };

export type Compressed = { id: number; compressed: string };
export type Decoded    = { id: number; decoded: string };
export type Label      = "SAFE" | "RISKY" | "LOST";
export type Verdict    = { id: number; label: Label; reason: string };

export type SegmentResult = {
  id: number; kind: SegmentKind; prefix: string;
  original: string; compressed: string; decoded: string | null; // null = not read back
  label: Label; reason: string;
  used: "compressed" | "original";
};

export type ModelPrice = { inputPerMTok: number; outputPerMTok: number };
export type Receipt = {
  model: string; price: ModelPrice | null;
  tokens: { original: number; compressed: number; final: number };
  percentSaved: number;
  dollarsSavedPerCall: number | null; dollarsSavedPer1000: number | null;
  counts: Record<Label, number>; fidelityLabel: string;
};

export type PipelineResult = {
  model: string; segments: SegmentResult[]; trailing: string;
  compressedText: string; finalText: string; finalGuardApplied: boolean;
  receipt: Receipt;
};

export type Stage = "split" | "compress" | "readBack" | "audit" | "restore" | "receipt";
export type PipelineEvent =
  | { type: "split"; segments: Segment[]; trailing: string }
  | { type: "compress"; compressed: Compressed[] }
  | { type: "readBack"; decoded: Decoded[] }
  | { type: "audit"; verdicts: Verdict[] }
  | { type: "restore"; used: { id: number; used: "compressed" | "original" }[]; finalText: string }
  | { type: "result"; result: PipelineResult }          // last event on success
  | { type: "error"; stage: Stage; code: ErrorCode; message: string };
export type ErrorCode = "refusal" | "max_tokens" | "api_error" | "bad_output";

export type SampleFixture = {
  id: string; title: string; description: string; text: string;
  recorded: { at: string; model: string; result: PipelineResult }; // ISO date
};
```

## 5. LLM provider (`lib/llm.ts`), R11

```ts
export interface LlmProvider {
  json(req: JsonRequest): Promise<unknown>;   // parsed JSON from the structured output
  countTokens(text: string): Promise<number>;
}
export type JsonRequest = {
  stage: "compress" | "readBack" | "audit";
  system: string; user: string; schema: object;
  effort: "low" | "medium"; maxTokens: number;
};
export class LlmError extends Error { constructor(public code: ErrorCode, message: string) }
```

`AnthropicProvider` (the only implementation; Bedrock can implement the same interface later):
- `new Anthropic()` reads `ANTHROPIC_API_KEY` from the server env. Constructed only in
  server code (route, scripts, MCP), never imported by client components.
- Every call: `model` from config, `max_tokens: 16000` (thinking at low/medium effort plus
  ~3k tokens of JSON for a 12k-char input), `output_config: { effort, format: { type:
  "json_schema", schema } }`, server-side fallback beta `server-side-fallback-2026-07-01` with
  `fallbacks: "default"` (R11.3). No `thinking` param, no `budget_tokens`, no prefill.
- `stop_reason` checked first (R11.1): `refusal` → `LlmError("refusal")`; `max_tokens` →
  `LlmError("max_tokens")`; anything other than `end_turn` → `LlmError("api_error")`. Only
  then is the first `text` block (thinking blocks skipped) parsed with `JSON.parse`;
  failure → `LlmError("bad_output")`.
- SDK errors (network, 5xx after retries, auth) → `LlmError("api_error")` carrying a
  plain message; the raw provider body is logged server-side without the key, never returned.
- Task A8 checks the exact parameter placement (`output_config`, `betas`, `fallbacks`)
  against the installed SDK's types before writing the call.

Test doubles live in `tests/helpers/`: `FakeProvider` (scripted responses, records every
request) and `ReplayProvider` (reads `fixtures/recordings/<id>.json`).

## 6. API route (`app/api/telegraph/route.ts`)

`export const runtime = "nodejs"; export const maxDuration = 300;` (three sequential Opus
calls can take 30–90 s; the value is checked against the Vercel plan limit at deploy).

`POST { text: string }`, checks in this order so bad input never spends rate-limit quota:

| Check | Response |
|---|---|
| body not JSON / `text` not a string | 400 `{ code: "bad_request", message }` |
| `text.trim() === ""` | 400 `{ code: "empty", message }` |
| `text.length > maxInputChars` | 400 `{ code: "too_long", message: "… limit 12,000 characters; yours is 13,402." }` (R1.6) |
| no `ANTHROPIC_API_KEY` | 503 `{ code: "no_key", message }` |
| rate limit hit | 429 `{ code: "rate_limited", retryAfterSeconds }` + `Retry-After` header (R6.5) |
| otherwise | 200 `application/x-ndjson` stream of `PipelineEvent`, one JSON object per line |

Errors after streaming starts arrive as an `error` event (the status is already 200).
Messages are fixed, plain strings per `ErrorCode` and stage, for example "The compress
operator refused this message." (R11.2, R11.4).

**Rate limit** (`lib/rateLimit.ts`): in-memory sliding window, `Map<ip, number[]>`, default
10 runs per IP per hour (`TELEGRAPHESE_RATE_LIMIT_PER_HOUR`). IP = first entry of
`x-forwarded-for`, else `x-real-ip`, else `"unknown"`. `check(ip, now)` takes the clock as an
argument for tests. Limitation: on Vercel each warm instance has its own map, so the limit is
best-effort. A shared store would need a database, which is out of scope. The input cap
bounds the cost of any single run.

## 7. UI

### 7.1 Composition

`app/page.tsx` (server) reads `lib/config.ts` and renders
`<TelegraphOffice live={hasApiKey} maxInputChars model samples />`. The API key never
reaches the client; only the boolean does (R9.5).

| Component | Shows | Requirement |
|---|---|---|
| `TelegraphOffice` | client root; owns `useReducer(officeReducer)`; desk layout | — |
| `TelegramBlank` | cream form, ruled lines, "Telegraphese Office" header, sample `<select>`, textarea, `n / 12,000` counter, SEND button, inline validation | R10.1, R1.6 |
| `TickerTape` | compressed text on a paper strip; prints character by character | R10.2, R1.7 |
| `ReadBackSlip` | decoded text on a second form, verbatim segments shown as original | R10.3 |
| `AuditView` | original text; each segment a focusable span with colour, text badge `[SAFE]`, distinct underline (solid / dashed / wavy) and a tooltip with the reason on hover and focus | R10.4, R9.1, R9.4 |
| `Receipt` | the R5 figures, model and price, framing footnote, stamp animation | R10.5, R5 |
| `FinalMessage` | final text + "Copy" button; button text changes to "Copied" | R4.4 |
| `ModeBanner` | "Recorded run (model, date). Live wire down: {reason}." | R6.4 |
| `Operator` | faint inline-SVG ghost at the desk; its status line doubles as stage progress ("WIRING STOP", "READING BACK STOP") | R10.6, R1.7 |
| `SounderToggle` | off by default; Web Audio click generated in code (no audio file), only after the user opts in | R9.3 |

Layout: one column below `md` (usable at 375 px), two columns (blank + receipt left, tape /
slip / audit right) above it. Palette: dark wood background with dim amber gaslight
gradients, cream paper (`#f3ead2`-ish) with dark ink text so body contrast is above 4.5:1;
the exact values are checked in B9. Fonts via `next/font/google`: Special Elite for forms,
tape and stamp; a readable serif (Libre Baskerville) for body text.

### 7.2 Client state (`lib/client/officeReducer.ts`)

```ts
type OfficeState = {
  status: "idle" | "running" | "done" | "error";
  mode: "live" | "fixture";
  fixtureReason?: "no_key" | "rate_limited" | "live_error";
  recorded?: { at: string; model: string };
  split?: SplitResult; compressed?: Compressed[]; decoded?: Decoded[];
  verdicts?: Verdict[]; result?: PipelineResult;
  error?: { message: string; suggestSample: boolean };
};
```
A pure reducer over `PipelineEvent` plus `start`, `fallback` and `reset` actions.
`readNdjson(response)` yields events from the stream.

### 7.3 Fixture fallback (R6.3)

On submit, `isSample = selectedSampleId && text === sample.text`.
- `live === false` → skip the network; if `isSample` replay, else show "Live wire down (no
  API key). Try a sample."
- 429, 503, network error, or an `error` event → if `isSample` replay with the matching
  reason, else show the error and suggest a sample.

`replayFixture(result)` turns a stored `PipelineResult` back into the same event sequence
(`split` → … → `result`), spaced ~400 ms apart (0 ms under reduced motion), so every component
animates exactly as in a live run.

### 7.4 Motion and sound (R9.2, R9.3)

All animation is CSS (`@keyframes` for tape print and stamp). A global
`@media (prefers-reduced-motion: reduce)` rule disables it, and `TickerTape` reads the same
media query to render full text immediately. The sounder `AudioContext` is created on the
toggle's click handler only.

## 8. Fixtures (R6.1, R12.3)

- 6 samples: one of this repo's steering files (`tech.md`), a customer-support system prompt,
  an agent tool-use prompt with a code block, a coding-style guide with lists, a RAG answer
  prompt with numbers and URLs, and a short pleasantry-heavy email prompt.
- `scripts/record-fixtures.ts` runs `runPipeline` with a `RecordingProvider` that wraps
  `AnthropicProvider` and saves every `json` response (by stage, in order) plus every
  `countTokens` result (by text). It writes `fixtures/samples/<id>.json` (text + result + date
  + model) and `fixtures/recordings/<id>.json`. Needs a real key; run in task C3.
- Fixtures are read by the UI (via `fixtures/index.ts`, static JSON imports), the e2e test and
  optionally the MCP server.
- Group A's e2e test uses a small hand-built recording (`tests/fixtures/mini-recording.json`)
  because real recordings do not exist yet. It is labelled synthetic; group C adds e2e tests
  on the real recordings.
- Changing the splitter or prompts after C3 breaks the replay tests on purpose; re-record.

## 9. MCP server and hook (optional groups D and E)

**MCP (`mcp/server.ts`)**: `@modelcontextprotocol/sdk` low-level `Server` with stdio
transport and JSON-Schema tool definitions (avoids a direct zod dependency).
- `compress { text }` → text content: final text, then a receipt summary.
- `verify { text }` → text content: per-segment `[LABEL] id: reason` lines, final text,
  receipt summary.
- Applies the input cap; missing key or `LlmError` → `{ isError: true, content: [message] }`
  (R7.3). Workspace MCP config for Kiro is added only after you confirm.

**Hook**: `.kiro/hooks/` entry on save of `.kiro/steering/*.md` that runs
`npm run verify:steering -- <file>` (`scripts/verify-steering.ts`), printing counts, tokens and
% saved. Report only; no writes (R8.2). Without a key it prints "verify skipped: no
ANTHROPIC_API_KEY" (R8.3). Each run makes three Opus calls, so the hook costs money per save.

## 10. Testing (R12)

Vitest, node environment, `@/` alias set in `vitest.config.ts`. All tests offline (R12.4).

### Correctness properties (fast-check)

| # | Property | File | Req |
|---|---|---|---|
| P1 | For any string `s`: `join(split(s)) === s` | `tests/sentences.test.ts` | R1.2 |
| P2 | Every segment's `text` contains a non-whitespace character | same | R1.2 |
| P3 | Ids are exactly `1..n` in order | same | R1.1 |
| P4 | A fenced code block in generated Markdown comes out as one `verbatim` segment equal to the block | same | R1.1 |
| P5 | Every RISKY or LOST row's choice is `original`, and its text appears verbatim in `finalText` | `tests/pipeline/restore.test.ts` | R4.1 |
| P6 | Choices keep row order; `finalText` equals prefixes + choices joined + trailing | same | R4.2 |
| P7 | With stub counter `c`, every chosen text has `c(chosen) ≤ c(original)`; after the final guard, `c(final) ≤ c(original)` | same | R4.3 |
| P8 | `dollarsSavedPerCall === (original − final) × price / 1e6` (within 1e-12) and per-1000 = 1000 × per call | `tests/pipeline/receipt.test.ts` | R5.3 |
| P9 | `0 ≤ percentSaved ≤ 100` for any token counts, and SAFE+RISKY+LOST = segment count | same | R5.2, R5.5 |

Splitter generators mix arbitrary unicode strings (for P1–P3) with a Markdown-ish generator
built from headings, list items, sentences, blank lines and code fences (for P4).

### Unit and e2e tests
- `tests/pipeline/parse.test.ts`: valid, malformed, unknown, duplicate and missing ids,
  empty strings, over-long reasons (R12.2).
- `tests/pipeline/readBack.test.ts`: a sentinel string in an original segment never appears
  in any request the `FakeProvider` records (R2.1).
- `tests/pipeline/audit.test.ts`: deterministic labels; retry once with missing ids only;
  RISKY fallback (R3.3, R3.5).
- `tests/llm.test.ts`: `AnthropicProvider` with a stubbed SDK client: refusal, max_tokens,
  thinking blocks skipped, bad JSON.
- `tests/rateLimit.test.ts`: 10 allowed, 11th blocked with correct `retryAfterSeconds`,
  window slides.
- `tests/pipeline/run.test.ts`: e2e with `ReplayProvider`; checks the event order and that the
  result matches the stored fixture (R12.3).

## 11. Error handling summary

| Failure | Behaviour |
|---|---|
| Empty / too long input | 400 before any model call; inline message on the blank |
| No API key | 503; sample → fixture with "no key" banner; custom text → suggest sample |
| Rate limit | 429 + retry time; same fallback with "rate limit" reason |
| Compress or read-back refusal / max_tokens / API error / bad JSON | `error` event naming the stage; sample → fixture ("live error") |
| Compressor omits id | segment kept as original, RISKY (R1.5, R3.3) |
| Read-back omits id | decoded `""` → LOST, original kept |
| Judge fails / misses ids | retry once; then RISKY, original kept |
| Final text counts more tokens than original | final guard: final = original, `finalGuardApplied` shown on receipt |

## 12. Dependencies

From tech.md: `next`, `react`, `react-dom`, `typescript`, `tailwindcss`, `@anthropic-ai/sdk`,
`vitest`, `fast-check`, `@modelcontextprotocol/sdk` (group D). The `create-next-app`
scaffold also brings `@types/*`, `@tailwindcss/postcss`, `eslint` and `eslint-config-next`.

**Not in tech.md, needs your approval:**
- `tsx` (dev only) to run `scripts/record-fixtures.ts`, `scripts/verify-steering.ts` and
  `mcp/server.ts`. Without it, those files get a separate `tsc` CommonJS build, which adds
  some config.

## 13. Decisions and trade-offs

- **Per-stage events, not token streaming.** Structured JSON outputs can't be shown until
  they parse, so the ticker animates the compressed text when the compress stage lands.
  This was agreed in R1.7.
- **One call per stage, not per segment.** 12k chars fits one call, ids keep alignment, and
  three calls instead of 3×n keeps latency and cost down.
- **Prefix-carrying segments.** These give exact round-trip and keep Markdown structure, so the
  final text is still a valid steering file.
- **Same reducer for live and fixture mode.** One rendering path halves UI testing.
- **No zod.** The judge output is validated by a small hand-written parser, and the MCP server
  uses JSON Schema tool definitions.

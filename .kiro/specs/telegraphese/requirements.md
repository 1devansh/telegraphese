# Requirements: Telegraphese

Source: `docs/BRIEF.md` (scope: §6) and `.kiro/steering/`. Numbering R1–R12 is stable; design
and tasks reference these ids.

## Introduction
Telegraphese compresses LLM prompts into telegraph style, reads the compressed text back,
audits each segment for lost meaning, restores what was lost, and reports honest token and
cost savings, all inside a telegraph-office interface.

## Glossary
- **Segment**: one unit produced by the deterministic splitter: `{id, text}`. Ids are
  integers starting at 1, unique and increasing in input order.
- **Separator**: the exact text before a segment that is not part of its content
  (whitespace plus any Markdown marker: list bullet or number, heading `#`s, blockquote `>`),
  kept by the splitter so the input can be rebuilt exactly and Markdown structure survives.
- **Pass-through segment**: a segment that is not sent to the compressor: fenced code blocks,
  YAML front matter at the start of the input, table rows, and lines with no letters or digits
  (such as `---`).
- **Live mode**: the pipeline calls the Anthropic API. **Fixture mode**: the UI shows a
  precomputed result from `fixtures/samples/`.
- **Input cap**: `TELEGRAPHESE_MAX_INPUT_CHARS`, default 12,000 characters.

## Requirements

### R1. Split and compress
**User story:** As a developer, I want to compress a prompt into telegraph style so that I pay for fewer tokens.
1. WHEN the user submits non-empty text up to the input cap THE SYSTEM SHALL split it with deterministic code (no model call) into segments `[{id, text}]`: each pass-through block (see Glossary) is one segment kept byte-for-byte; each list item and each heading is one segment; other text is split into sentences.
2. THE SYSTEM SHALL produce no empty or whitespace-only segments, and joining the segments in order with their separators SHALL reproduce the input exactly.
3. THE SYSTEM SHALL send every non-pass-through segment to the model and receive structured JSON `[{id, compressed}]` in telegraph style (articles and filler dropped, `STOP` between clauses), keeping every number, name, constraint, URL and code identifier.
4. THE SYSTEM SHALL NOT send pass-through segments to the compressor; their compressed text SHALL equal their original text.
5. IF the compressor omits an id THEN THE SYSTEM SHALL treat that segment's compressed text as its original text. IF the compressor returns an id that was not in the input THEN THE SYSTEM SHALL ignore it.
6. IF the input is empty or exceeds the input cap THEN THE SYSTEM SHALL reject it with a message stating the limit and the input's length, and SHALL NOT call the model.
7. WHILE the pipeline runs THE SYSTEM SHALL stream a progress event to the UI as each stage (split, compress, read-back, audit, restore, receipt) completes, and the ticker tape SHALL print the compressed segments when the compress event arrives.

### R2. Read-back
**User story:** As a developer, I want the compressed text decoded independently so that I can see what a model actually understands from it.
1. WHEN compression finishes THE SYSTEM SHALL decode the compressed segments into plain English in a separate model call whose request contains only the compressed segments and the decoding instructions, never the original text, and SHALL receive structured JSON `[{id, decoded}]`.
2. THE SYSTEM SHALL NOT send pass-through segments or segments covered by R1.5 to the read-back call.
3. IF the read-back omits an id THEN THE SYSTEM SHALL treat that segment's decoded text as empty.

### R3. Audit
**User story:** As a developer, I want each segment checked so that I know exactly what compression lost.
1. WHEN read-back finishes THE SYSTEM SHALL ask a judge model to compare `original[id]` with `decoded[id]` for every segment sent to read-back, and SHALL receive structured JSON `[{id, label, reason}]`.
2. THE judge SHALL use these labels: **SAFE**: every fact, number, name, constraint and instruction survives with the same meaning. **RISKY**: the core meaning survives but something is weakened, ambiguous or reworded in a way that could change behaviour (for example "must" became "should"). **LOST**: a fact, number, name, constraint or instruction is missing or changed.
3. THE SYSTEM SHALL label every pass-through segment SAFE with the reason "Kept verbatim (code or markup)", every R1.5 segment RISKY with the reason "Compressor returned no text; original kept", and every segment with empty decoded text LOST, all without a judge call.
4. Every reason SHALL be one line of at most 160 characters.
5. IF the judge's output cannot be parsed or is missing ids THEN THE SYSTEM SHALL retry once; IF it still fails THEN THE SYSTEM SHALL label each unjudged segment RISKY with the reason "Judge unavailable; original kept".

### R4. Restore
**User story:** As a developer, I want risky parts kept in plain English so that I never ship a prompt that silently lost meaning.
1. FOR each segment THE SYSTEM SHALL use `compressed[id]` only IF its label is SAFE AND its token count is lower than `original[id]`'s; otherwise it SHALL use `original[id]` verbatim.
2. THE SYSTEM SHALL join the chosen segments in id order using the original separators.
3. IF the token count of the joined final text exceeds the original's THEN THE SYSTEM SHALL use the original text as the final text, so final tokens ≤ original tokens in every case.
4. THE SYSTEM SHALL let the user copy the final text with one click and SHALL confirm the copy in text (not only by colour or icon).

### R5. Receipt
**User story:** As a developer, I want honest numbers so that I can decide whether compression is worth it.
1. THE SYSTEM SHALL count original, compressed (all segments compressed, before restore) and final token counts with the Anthropic SDK's `messages.countTokens()`, never with character estimates or another tokenizer.
2. THE SYSTEM SHALL show % saved = (original − final) ÷ original × 100, rounded to one decimal place and always between 0 and 100.
3. THE SYSTEM SHALL show $ saved per call = (original − final) × input price per token, and $ saved per 1,000 calls = 1,000 × that, using the input price for the configured model from `lib/pricing.ts`, and SHALL show the model id and price used.
4. IF the configured model has no entry in `lib/pricing.ts` THEN THE SYSTEM SHALL show token counts and state that dollar figures are unavailable for that model.
5. THE SYSTEM SHALL show the SAFE, RISKY and LOST counts and SHALL label fidelity as "LLM-judged" (for example "LLM-judged: 11 of 14 segments SAFE"), never as a single accuracy percentage.

### R6. Demo without a key
**User story:** As a judge, I want the app to work immediately so that I can evaluate it without setup.
1. THE SYSTEM SHALL bundle 5–8 sample prompts in `fixtures/samples/`, including at least one Kiro steering file, each with a precomputed result produced by a real pipeline run (not written by hand) and stored as plain JSON.
2. WHEN the user picks a sample THE SYSTEM SHALL fill the telegram blank with its text.
3. IF no API key is configured OR the per-IP rate limit is reached OR a live run fails THEN, for a sample, THE SYSTEM SHALL show its precomputed result; for custom text, THE SYSTEM SHALL show no result and SHALL suggest trying a sample.
4. WHEN a precomputed result is shown THE SYSTEM SHALL say so in visible text, with the reason (no key, rate limit or live error) and the date and model of the recorded run.
5. THE rate limit SHALL be configurable (default 10 live runs per IP per hour); WHEN it is reached THE SYSTEM SHALL return HTTP 429 with the time until the next run is allowed.

### R7. MCP server (should)
**User story:** As a Kiro user, I want to call Telegraphese from my agent so that it can compress and verify context itself.
1. THE SYSTEM SHALL provide a stdio MCP server with two tools: `compress` (text → restored final text + receipt) and `verify` (text → per-segment labels and reasons + restored final text + receipt).
2. Both tools SHALL run the same pipeline as the web app and SHALL apply the input cap.
3. IF `ANTHROPIC_API_KEY` is not set or the pipeline fails THEN the tool SHALL return an MCP error result with a readable message instead of crashing the server.

### R8. Steering verify hook (should)
**User story:** As a Kiro user, I want my steering files checked on save so that I know whether compressing them is safe.
1. WHEN a file matching `.kiro/steering/*.md` is saved THE SYSTEM SHALL run verify on it and report the SAFE/RISKY/LOST counts, original and final tokens, and % saved.
2. THE hook SHALL report only and SHALL NOT modify the steering file.
3. IF no API key is available THEN THE hook SHALL report that verify was skipped and why.

### R9. Accessibility and safety
1. THE SYSTEM SHALL show SAFE/RISKY/LOST as text labels as well as colour.
2. WHEN `prefers-reduced-motion` is set THE SYSTEM SHALL show ticker tape text and the receipt stamp without animation.
3. THE SYSTEM SHALL keep sound off by default, SHALL never autoplay sound, and SHALL play the sounder click only after the user turns it on.
4. Text SHALL meet WCAG 2.1 AA contrast (4.5:1 for body text), and every interactive element, including audit reasons, SHALL be reachable and usable by keyboard.
5. THE SYSTEM SHALL read `ANTHROPIC_API_KEY` only on the server and SHALL never send it to the browser or write it to logs.

### R10. Telegraph-office UI
**User story:** As a user, I want each step shown as a part of a telegraph office so that the design explains what the tool is doing.
1. THE input SHALL be a telegram blank: a cream paper form with ruled lines, an original "Telegraphese Office" header, a sample picker, a character counter showing the input cap, and a send button. No real telegraph company's name or logo SHALL appear anywhere.
2. THE compressed output SHALL appear on a ticker tape (R1.7).
3. THE decoded text SHALL appear on a read-back slip, a second form.
4. THE audit view SHALL show the original text with each segment highlighted green (SAFE), amber (RISKY) or red (LOST) plus its text label, and SHALL show the judge's reason on hover and on keyboard focus.
5. THE receipt SHALL show the R5 figures on a stamped receipt with a rubber-stamp animation (R9.2 applies).
6. THE page SHALL use a dim gaslight palette with a faint ghostly operator at the desk, and SHALL remain usable at 375 px width.

### R11. Errors
**User story:** As a user, I want failures explained in plain words so that I know what happened and what to do next.
1. THE SYSTEM SHALL check `stop_reason` on every model response before reading its content.
2. IF a compress or read-back response is a refusal or stops at `max_tokens` THEN THE SYSTEM SHALL stop the run and show a plain-language error naming the stage; for a sample, R6.3 applies.
3. THE SYSTEM SHALL use the SDK's server-side refusal fallback (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`) on every model call.
4. Error messages shown to users SHALL NOT include stack traces, API keys or raw provider error bodies.

### R12. Testing
1. Property-based tests (fast-check) SHALL cover: the splitter (R1.1, R1.2, id order); restore (every RISKY or LOST segment appears verbatim in the final text, order is kept, final tokens ≤ original tokens) using a deterministic token-count stub; and receipt maths (dollar totals equal tokens × price, percentages within 0–100).
2. Unit tests SHALL cover parsing of judge output, including malformed and missing-id cases (R3.5).
3. One end-to-end test SHALL run the full pipeline on a fixture using recorded model responses, with no live API call.
4. `npm test` SHALL run all tests without network access or an API key.

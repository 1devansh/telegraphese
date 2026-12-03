# Requirements: Telegraphese

Seed requirements written from `docs/BRIEF.md`. Refine them in Kiro's spec flow, then let
Kiro generate `design.md` and `tasks.md` in this folder.

## Introduction
Telegraphese compresses LLM prompts into telegraph style, reads the compressed text back,
audits each sentence for lost meaning, restores what was lost, and reports honest token and
cost savings, all inside a telegraph-office interface.

## Requirements

### R1. Compress
**User story:** As a developer, I want to compress a prompt into telegraph style so that I pay for fewer tokens.
1. WHEN the user submits text up to the input cap THE SYSTEM SHALL split it with deterministic code into numbered segments `[{id, text}]` (sentences, list items; code blocks kept whole).
2. THE SYSTEM SHALL compress each segment into telegraph style, returning structured JSON `[{id, compressed}]` with the same ids, keeping every number, name, constraint, URL and code identifier.
3. WHEN the input exceeds the cap THE SYSTEM SHALL reject it with a clear message and not call the model.
4. WHILE compression is running THE SYSTEM SHALL stream the output onto the ticker tape.

### R2. Read-back
**User story:** As a developer, I want the compressed text decoded independently so that I can see what a model actually understands from it.
1. WHEN compression finishes THE SYSTEM SHALL decode the compressed segments into plain English in a separate call that does not include the original text, returning `[{id, decoded}]`.

### R3. Audit
**User story:** As a developer, I want each sentence checked so that I know exactly what compression lost.
1. WHEN read-back finishes THE SYSTEM SHALL compare `original[id]` with `decoded[id]` for every segment.
2. THE SYSTEM SHALL label every segment SAFE, RISKY or LOST with a one-line reason, using structured JSON output.
3. IF the judge's output cannot be parsed THEN THE SYSTEM SHALL retry once and otherwise mark every segment RISKY.

### R4. Restore
**User story:** As a developer, I want risky parts kept in plain English so that I never ship a prompt that silently lost meaning.
1. FOR each segment THE SYSTEM SHALL use `compressed[id]` only IF it is SAFE AND uses fewer tokens than `original[id]`; otherwise it SHALL use `original[id]` verbatim.
2. THE SYSTEM SHALL join the chosen segments in their original order, so the final output never has more tokens than the original.
3. THE SYSTEM SHALL let the user copy the final output with one click.

### R5. Receipt
**User story:** As a developer, I want honest numbers so that I can decide whether compression is worth it.
1. THE SYSTEM SHALL count original, compressed and final tokens with Claude's token-counting endpoint.
2. THE SYSTEM SHALL show % saved, $ saved per call and per 1,000 calls using the configured model price.
3. THE SYSTEM SHALL show SAFE/RISKY/LOST counts and label fidelity as "LLM-judged".

### R6. Demo without a key
**User story:** As a judge, I want the app to work immediately so that I can evaluate it without setup.
1. THE SYSTEM SHALL offer 5-8 sample prompts with precomputed results.
2. IF no API key is configured OR the rate limit is reached THEN THE SYSTEM SHALL show the precomputed result for samples and explain why live mode is unavailable.

### R7. MCP server (should)
**User story:** As a Kiro user, I want to call Telegraphese from my agent so that it can compress and verify context itself.
1. THE SYSTEM SHALL provide a stdio MCP server with tools `compress` (text → compressed text + receipt) and `verify` (text → audit + restored final + receipt).

### R8. Steering verify hook (should)
**User story:** As a Kiro user, I want my steering files checked on save so that I know whether compressing them is safe.
1. WHEN a file in `.kiro/steering/` is saved THE SYSTEM SHALL run verify and report the SAFE/RISKY/LOST counts and token savings.

### R9. Accessibility and safety
1. THE SYSTEM SHALL never rely on colour alone for SAFE/RISKY/LOST.
2. THE SYSTEM SHALL respect `prefers-reduced-motion` and keep sound off by default.
3. THE SYSTEM SHALL keep the API key server-side and rate-limit API routes per IP.

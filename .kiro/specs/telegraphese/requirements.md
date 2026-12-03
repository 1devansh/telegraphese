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
1. WHEN the user submits text up to the input cap THE SYSTEM SHALL return a telegraph-style version that keeps every number, name, constraint, URL and code identifier.
2. WHEN the input exceeds the cap THE SYSTEM SHALL reject it with a clear message and not call the model.
3. WHILE compression is running THE SYSTEM SHALL stream the output onto the ticker tape.

### R2. Read-back
**User story:** As a developer, I want the compressed text decoded independently so that I can see what a model actually understands from it.
1. WHEN compression finishes THE SYSTEM SHALL decode the compressed text into plain English in a separate call that does not include the original text.

### R3. Audit
**User story:** As a developer, I want each sentence checked so that I know exactly what compression lost.
1. WHEN read-back finishes THE SYSTEM SHALL split the original into sentences with deterministic code.
2. THE SYSTEM SHALL label every original sentence SAFE, RISKY or LOST with a one-line reason, using structured JSON output.
3. IF the judge's output cannot be parsed THEN THE SYSTEM SHALL retry once and otherwise mark every sentence RISKY.

### R4. Restore
**User story:** As a developer, I want risky parts kept in plain English so that I never ship a prompt that silently lost meaning.
1. THE SYSTEM SHALL produce a final output in which every RISKY or LOST sentence appears verbatim from the original.
2. THE SYSTEM SHALL let the user copy the final output with one click.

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

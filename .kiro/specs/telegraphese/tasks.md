# Tasks: Telegraphese

Implements `design.md`. Each group leaves the repo in a submittable state. Run `npm test`
after every task. Tasks marked `*` are optional (groups D and E).

## A. Core pipeline + property-based tests

- [x] A1. Scaffold the project
  - Next.js App Router + TypeScript (strict) + Tailwind, npm. Add `@anthropic-ai/sdk`,
    dev: `vitest`, `fast-check`, `tsx`. `vitest.config.ts` with `@/` alias, node env.
  - Scripts: `dev`, `build`, `start`, `test` (`vitest run`), `typecheck`.
  - Add the "run tests on save of lib/ or tests/ .ts" Kiro hook. Update `structure.md`.
  - _Requirements: R12.4_
- [x] A2. Types, config and pricing
  - `lib/types.ts` (design §4), `lib/config.ts` (env with defaults), `lib/pricing.ts`.
  - _Requirements: R5.3, R5.4, R6.5_
- [x] A3. Deterministic splitter
  - `lib/sentences.ts`: `split()` and `join()` per design §3.1; unit tests for each rule
    (front matter, fences, tables, headings, lists, blockquotes, abbreviations, paths).
  - _Requirements: R1.1, R1.2_
- [x] A4. Splitter property tests
  - P1–P4 in `tests/sentences.test.ts`; fix anything they find.
  - _Requirements: R12.1_
- [x] A5. Restore + property tests
  - `lib/pipeline/restore.ts` + `applyFinalGuard`; P5–P7 with a stub counter.
  - _Requirements: R4.1–R4.3, R12.1_
- [x] A6. Receipt + property tests
  - `lib/pipeline/receipt.ts`; P8–P9.
  - _Requirements: R5.2–R5.5, R12.1_
- [x] A7. Output parsers
  - `lib/pipeline/parse.ts`: `parseCompressed`, `parseDecoded`, `parseVerdicts`; unit tests.
  - _Requirements: R1.5, R2.3, R3.4, R12.2_
- [x] A8. LLM provider
  - `lib/llm.ts`: interface, `LlmError`, `AnthropicProvider` (structured output, effort,
    fallback beta, `stop_reason` checks, `countTokens`). Check param placement against the
    installed SDK types. Unit tests with a stubbed client.
  - _Requirements: R5.1, R11.1–R11.4_
- [x] A9. Prompts, compress and read-back
  - `lib/pipeline/prompts.ts`, `compress.ts`, `readBack.ts`; test helpers `FakeProvider`;
    sentinel test that read-back never sees original text.
  - _Requirements: R1.3–R1.5, R2.1–R2.3_
- [x] A10. Audit
  - `lib/pipeline/audit.ts`: deterministic labels, judge call, retry missing ids once,
    RISKY fallback; unit tests.
  - _Requirements: R3.1–R3.5_
- [x] A11. Orchestrator
  - `lib/concurrency.ts`, `lib/pipeline/run.ts`: stages, events, token counting with cache
    and limit 5, final guard, receipt.
  - _Requirements: R1.7, R4, R5.1_
- [x] A12. End-to-end replay test
  - `ReplayProvider`, synthetic `tests/fixtures/mini-recording.json`, event-order and result
    checks in `tests/pipeline/run.test.ts`.
  - _Requirements: R12.3_
- [x] A13. Rate limiter
  - `lib/rateLimit.ts` + tests.
  - _Requirements: R6.5_
- [x] A14. API route
  - `app/api/telegraph/route.ts`: validation, key check, rate limit, NDJSON stream; tests
    for the non-stream responses.
  - _Requirements: R1.6, R6.5, R9.5, R11.2, R11.4_

## B. Telegraph-office UI

- [ ] B1. Layout, fonts, palette
  - `app/layout.tsx`, `globals.css` (paper, tape, gaslight, reduced-motion rules),
    `app/page.tsx` server component passing config.
  - _Requirements: R10.6, R9.2, R9.5_
- [ ] B2. Client state
  - `lib/client/officeReducer.ts`, `readNdjson.ts`, `replayFixture.ts`; reducer tests.
  - _Requirements: R1.7, R6.3_
- [ ] B3. TelegramBlank
  - _Requirements: R10.1, R1.6_
- [ ] B4. TickerTape
  - _Requirements: R10.2, R9.2_
- [ ] B5. ReadBackSlip
  - _Requirements: R10.3_
- [ ] B6. AuditView
  - _Requirements: R10.4, R9.1, R9.4_
- [ ] B7. Receipt and FinalMessage
  - _Requirements: R10.5, R5, R4.4_
- [ ] B8. ModeBanner, Operator, SounderToggle, TelegraphOffice wiring
  - _Requirements: R6.3, R6.4, R9.3, R10.6_
- [ ] B9. Accessibility and build check
  - Contrast values, keyboard path, 375 px, reduced motion; `npm run build` passes.
  - _Requirements: R9_

## C. Fixtures + deploy

- [ ] C1. Sample texts
  - 6 samples in `fixtures/samples/<id>.json` with `recorded: null`; `fixtures/index.ts`.
  - _Requirements: R6.1, R6.2_
- [ ] C2. Recorder script
  - `scripts/record-fixtures.ts` with `RecordingProvider`; `npm run record`.
  - _Requirements: R6.1, R12.3_
- [ ] C3. Record real runs (needs `ANTHROPIC_API_KEY`)
  - Run `npm run record`, review the results, commit fixtures and recordings.
  - _Requirements: R6.1_
- [ ] C4. Replay e2e tests on real recordings
  - Tests skip samples that have no recording yet.
  - _Requirements: R12.3_
- [ ] C5. README, `.env.example`, Vercel settings
  - _Requirements: R6, R9.5_
- [ ] C6. Deploy to Vercel (needs your Vercel account)
  - Set `ANTHROPIC_API_KEY`; check the no-key fallback and the rate limit on the live URL.
  - _Requirements: R6_

## D. MCP server (optional)

- [ ]* D1. `mcp/server.ts`: stdio server, tools `compress` and `verify`, error results;
  handler tests with `FakeProvider`.
  - _Requirements: R7.1–R7.3_
- [ ]* D2. `npm run mcp` script and README section for adding it to Kiro.
  - _Requirements: R7.1_

## E. Steering-verify hook (optional)

- [ ]* E1. `scripts/verify-steering.ts` + `npm run verify:steering`; formatter test.
  - _Requirements: R8.1–R8.3_
- [ ]* E2. Kiro hook on save of `.kiro/steering/*.md` that runs the script and reports.
  - _Requirements: R8.1, R8.2_

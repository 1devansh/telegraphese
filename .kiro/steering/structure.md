# Project structure

Layout as built (matches `.kiro/specs/telegraphese/design.md` §2). Update this file if the
layout changes.

```
app/
  layout.tsx            fonts, palette
  page.tsx              server component: reads config, renders <TelegraphOffice>
  api/telegraph/route.ts  POST: validate → key check → rate limit → NDJSON pipeline stream
lib/
  types.ts              all shared types
  config.ts             env reading (model, input cap, rate limit, hasApiKey)
  pricing.ts            model prices
  sentences.ts          deterministic segment splitter: split() / join()
  llm.ts                LlmProvider interface + AnthropicProvider
  telegraphHandler.ts   POST handler logic with injected deps (route.ts is a thin wrapper)
  concurrency.ts        mapLimit()
  rateLimit.ts          in-memory sliding-window limiter
  pipeline/
    prompts.ts          system prompts + JSON schemas
    parse.ts            validators for model JSON
    compress.ts         original -> telegraphese
    readBack.ts         telegraphese -> plain English (never sees original)
    audit.ts            per-segment SAFE / RISKY / LOST with reasons
    restore.ts          choose compressed or original per segment; final guard
    receipt.ts          % and $ saved
    run.ts              runPipeline(): orchestrates the stages, emits events
  client/               officeReducer, readNdjson, replayFixture (browser-safe)
components/             TelegraphOffice, TelegramBlank, TickerTape, ReadBackSlip, AuditView,
                        Receipt, FinalMessage, ModeBanner, Operator, SounderToggle
fixtures/
  samples/              sample prompts + precomputed results (JSON)
  recordings/           raw model responses for e2e replay (JSON)
scripts/                record-fixtures.ts, verify-steering.ts (run with tsx)
mcp/                    stdio MCP server: tools `compress`, `verify`
tests/                  Vitest unit + fast-check property tests; helpers/ has fake providers
docs/                   BRIEF.md, SUBMISSION.md, KIRO_LOG.md
.kiro/                  steering, specs, hooks (never gitignored)
```

## Conventions
- TypeScript strict mode.
- One component per file in `components/`.
- Tests sit in `tests/` and mirror `lib/` names (`tests/pipeline/restore.test.ts`).
- Fixtures are plain JSON so the MCP server and the UI can both read them.
- `lib/` imports use relative paths so `tsx` scripts and the MCP server run without the
  Next.js alias; `app/` and `components/` may use `@/`.

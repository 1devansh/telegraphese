---
inclusion: always
---

# Project structure

Suggested layout. Adjust if the spec's design says otherwise, then update this file.

```
app/                    Next.js routes
  page.tsx              Telegraph office UI
  api/telegraph/route.ts  POST: runs the full pipeline, streams progress
lib/
  llm.ts                Anthropic client wrapper (provider interface)
  pipeline/
    compress.ts         original -> telegraphese
    readBack.ts         telegraphese -> plain English (never sees original)
    audit.ts            per-sentence SAFE / RISKY / LOST with reasons
    restore.ts          merge restored sentences into final output
    receipt.ts          token counts, % and $ saved
  sentences.ts          deterministic sentence splitter
  pricing.ts            model prices
  rateLimit.ts
components/             TelegramBlank, TickerTape, ReadBackSlip, AuditView, Receipt
fixtures/samples/       5-8 sample prompts + precomputed results (JSON)
mcp/                    stdio MCP server: tools `compress`, `verify`
tests/                  Vitest unit + fast-check property tests
docs/                   BRIEF.md, SUBMISSION.md, KIRO_LOG.md
.kiro/                  steering, specs, hooks (never gitignored)
```

## Conventions
- TypeScript strict mode.
- One component per file in `components/`.
- Tests sit in `tests/` and mirror `lib/` names (`tests/pipeline/restore.test.ts`).
- Fixtures are plain JSON so the MCP server and the UI can both read them.

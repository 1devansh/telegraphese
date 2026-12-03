# Project structure

Layout as built (matches `.kiro/specs/telegraphese/design.md` §2). Update this file if the
layout changes.

```
app/
  layout.tsx            fonts, palette
  page.tsx              server component: reads config, renders the story page around <TelegraphOffice>
  api/telegraph/route.ts  POST: validate → key check → rate limit → NDJSON pipeline stream
lib/
  types.ts              all shared types
  config.ts             env reading (model, input cap, rate limit, hasApiKey)
  pricing.ts            model prices
  sentences.ts          deterministic segment splitter: split() / join()
  llm.ts                LlmProvider interface + AnthropicProvider
  telegraphHandler.ts   POST handler logic with injected deps (route.ts is a thin wrapper)
  recording.ts          Recording format + RecordingProvider (for fixtures)
  report.ts             plain-text verify report (steering hook)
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
  client/               browser-safe
    officeReducer.ts    office UI state from pipeline events
    readNdjson.ts       NDJSON stream reader
    replayFixture.ts    plays a precomputed sample as pipeline events
    morse.ts            International Morse helpers: toMorse(), keySteps() key timings
    wireBus.ts          browser-side event bus: office pipeline progress drives the hero scene and the rail
components/             office: TelegraphOffice, TelegramBlank, TickerTape, ReadBackSlip, AuditView,
                        Receipt, FinalMessage, ModeBanner, Operator, LabelTag, SounderToggle,
                        format.ts, useReducedMotion.ts
  site/                 page sections: SmoothScroll (Lenis + GSAP), SiteNav, Hero, SplitWords,
                        SounderContext, StorySections (re-exports), CostStory, HowItWorks,
                        HonestNumbers, FinalCta, SiteFooter, useReveal, story.css
  hero/                 HeroCanvas (lazy client-only wrapper) + react-three-fiber scene: HeroScene,
                        MidnightWire, TelegraphKey, Sounder, Atmosphere, materials.ts, useWireSignals.ts
  office/               PipelineRail, useCountUp, useTilt
fixtures/
  catalog.json          sample ids, titles and source files
  sources/              sample prompt texts (Markdown)
  samples/              generated: sample text + precomputed result (JSON)
  recordings/           raw model responses for e2e replay (JSON)
  index.ts              typed sample list for the UI
scripts/                sync-samples, record-fixtures, verify-steering (run with tsx, wrap code in main());
                        check-scroll.mjs (plain node: scroll guard used by a hook)
mcp/                    server.ts (stdio) + tools.ts (transport-free handlers): `compress`, `verify`
tests/                  Vitest unit + fast-check property tests; helpers/ has fake providers
.kiro/                  steering (incl. design.md for UI files), specs, hooks, agents (design-reviewer),
                        settings/mcp.json (the Telegraphese MCP server); never gitignored
```

## Conventions
- TypeScript strict mode.
- One component per file in `components/`.
- Tests sit in `tests/` and mirror `lib/` names (`tests/pipeline/restore.test.ts`).
- Fixtures are plain JSON so the MCP server and the UI can both read them.
- `lib/` imports use relative paths so `tsx` scripts and the MCP server run without the
  Next.js alias; `app/` and `components/` may use `@/`.

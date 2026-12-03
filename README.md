# Telegraphese

**A telegraph office for your prompts. Pay per word, like 1866, and get every message read back.**

Built for **Kiroween 2026** (Resurrection category).

> Status: in development. The live app and demo video links will be added before submission.

## What it is
In the telegraph era, you paid per word, so people wrote `ARRIVING TUESDAY STOP SEND MONEY STOP`.
For a fee, the office would also *repeat the message back* so mistakes were caught before they
did harm.

LLM tokens have the same economics. Telegraphese:

1. **Compresses** your prompt into telegraph style.
2. **Reads it back** with a second call that never sees the original.
3. **Audits** every sentence as SAFE, RISKY or LOST.
4. **Restores** anything risky in plain English.
5. Prints a **receipt** with real token counts (Claude's own counter) and the dollars you save.

Other compressors exist (see [prior art](docs/BRIEF.md#9-prior-art-acknowledge-openly-in-the-readme-and-write-up)).
Telegraphese's job is to show you the honest trade-off on *your* text.

## For the builder: start here in Kiro
1. Open this folder in **Kiro IDE**.
2. Read [`docs/BRIEF.md`](docs/BRIEF.md). Steering docs in `.kiro/steering/` load automatically.
3. Open the spec at `.kiro/specs/telegraphese/requirements.md`, refine it, then have Kiro
   generate **design** and **tasks** and work through the tasks.
4. Create the hooks in Kiro's Agent Hooks panel (for example: run tests on save; verify
   steering files on save, from requirement R8).
5. Log what you do in [`docs/KIRO_LOG.md`](docs/KIRO_LOG.md) for the write-up.
6. Before submitting, go through [`docs/SUBMISSION.md`](docs/SUBMISSION.md).

## Running locally (once built)
```bash
npm install
cp .env.example .env.local   # add your ANTHROPIC_API_KEY
npm run dev
npm test
```

## License
[MIT](LICENSE)

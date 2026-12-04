# Writing a good ticket

Workers start with no memory of this conversation. The ticket is all they have.
Template: `skills/delegate/references/TEMPLATE.md`.

## Content
- **One concern per ticket.** If you need "and" to describe it, split it.
- **Explicit WRITE SET.** List every file the worker may create or change. Manifests and
  lockfiles count. Anything else is out of bounds.
- **A check that proves it is done.** Give the exact command (tests, typecheck, lint) and what
  passing looks like. Put it in EXPECTED OUTCOME and MUST DO.
- **Paste the essentials inline.** Types, signatures, exact behaviour, relevant rules from
  AGENTS.md or steering. Do not make the worker guess or go hunting.
- **MUST NOT guardrails.** Keep them: no git commit, push, branch, reset or stash; no new
  dependencies; no edits outside the WRITE SET; no printing secrets. Workers run with all tools
  auto-approved, so this block is the only guardrail.
- **End with the REPORT block** (STATUS, FILES, TESTS, NOTES) so the result is easy to read.

## Model seat (front matter `model:`, only when the default is wrong)
- `claude-haiku-5.5` or `qwen3-coder-next`: mechanical work (scaffolding, fixtures, renames).
- `claude-sonnet-5.5` (default): ordinary feature work.
- `claude-opus-5.5`: tricky logic. First ask whether doing it yourself is cheaper.

## After the run
- Never trust the report. Read `git diff` against the ticket and run the checks yourself.
- Revert or justify any file outside the WRITE SET.
- Never retry the same ticket unchanged a third time. Fix the context, change the model, or do it.
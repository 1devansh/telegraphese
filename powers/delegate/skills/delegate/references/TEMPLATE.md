---
# Optional per-ticket overrides. Delete any line you don't need.
# backend: kiro
# model: claude-haiku-5.5  # cheap model for mechanical work
# effort: low
# timeout: 30              # minutes
---

# T-000: <short title>

Spec task: <task id from .kiro/specs/telegraphese/tasks.md, or "none">

## TASK
<One paragraph: what to build or change.>

## EXPECTED OUTCOME
<What someone could check to see it's done, e.g. "`npm test` passes and tests/sentences.test.ts covers X, Y, Z".>

## CONTEXT
- Steering docs in .kiro/steering/ apply (they load automatically).
- Relevant files: <paths>
- Interfaces or types to match: <paste the essential lines here; don't make the worker guess>

## WRITE SET
Only these files may be created or changed:
- <path>
- <path>

## MUST DO
- Run `<test command>` before reporting and include the result.
- Write text files as UTF-8 **without a BOM** (PowerShell `Set-Content -Encoding utf8` adds one; use your file-write tool or Node `fs.writeFileSync`).
- <other requirement>

## MUST NOT
- No git commit, push, branch, reset or stash.
- No global installs and no new dependencies unless listed here: <none>.
- No edits outside the WRITE SET. If one is needed, stop and report NEEDS_CONTEXT.
- No edits to .kiro/, .delegate/ or docs/ unless they are in the WRITE SET.
- Don't print or write secrets from .env files.

## OUTPUT FORMAT
End your final message with exactly this block:

```
REPORT
STATUS: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED
FILES: <files you changed>
TESTS: <command run> -> <pass/fail counts, or "not run" and why>
NOTES: <concerns, assumptions, anything the reviewer should check first>
```

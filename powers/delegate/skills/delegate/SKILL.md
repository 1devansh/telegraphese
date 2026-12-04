---
name: delegate
description: Orchestrator mode. The Kiro agent plans, writes task tickets and verifies; cheaper kiro-cli workers write the code, each in its own visible window. Use when the user says delegate, farm out, orchestrate, parallel agents, "have a worker build it", or asks to split a goal into tickets.
---

# Delegate: you orchestrate, kiro-cli workers build

You are the lead (the Kiro agent). Spend your effort on judgment: planning, writing tickets,
reviewing diffs, running tests and deciding. Workers do the typing.

## The script
`node <power>/skills/delegate/scripts/delegate.mjs <command>`, run from inside the target project.
Resolve `<power>` from where this power is installed; do not assume a fixed path. Below it is
written as `DELEGATE`.

Config: `scripts/config.json` (next to the script) sets the default backend and models. A project
can override any key in `<project>/.kiro/delegate.json`. Ticket template:
`references/TEMPLATE.md`.

If the user gave a goal, that is the job. Otherwise ask what to build.

## First time in a project
1. `DELEGATE check`: `kiro-cli` is installed and logged in, and git is usable. Without git,
   changed-file detection is off; tell the user.
2. `DELEGATE init`: creates `.delegate/tasks/` and adds `.delegate/runs/` to `.gitignore`.
3. Read the project's own rules (AGENTS.md, `.kiro/steering/`, README). Workers load
   `.kiro/steering` and AGENTS.md on their own; for anything else, paste the essentials into tickets.

## Loop
1. **Plan.** Split the goal into tickets a mid-tier model can finish in one go: one concern, a
   clear WRITE SET, and a check that proves it is done. Show the user the plan (tickets and
   order) in a few lines before the first dispatch.
2. **Write the ticket.** Copy the template to `.delegate/tasks/T-<nnn>-<slug>.md`. Paste the
   essentials inline: types, signatures, exact behaviour, the test command. Workers start cold.
   See the `tickets` steering file.
3. **Pick the seat** with front matter, only when the default is wrong:
   - `model: claude-haiku-5.5` or `qwen3-coder-next`: mechanical work.
   - default (`claude-sonnet-5.5`): ordinary feature work.
   - `model: claude-opus-5.5`: tricky logic. First ask whether doing it yourself is cheaper.
4. **Dispatch.** Make sure `git status` is clean or committed first, so the worker's diff is the
   only change. Run `DELEGATE run .delegate/tasks/T-001-foo.md` as a background process. On
   Windows a window opens and follows the worker live. Tell the user it is running. When it
   exits you get a short summary: worker STATUS, changed files, and the REPORT.
5. **Verify. Do not trust the report.** Read `git diff` against the ticket. Revert or justify any
   file outside the WRITE SET. Run the project's real checks yourself (tests, typecheck, lint).
6. **Decide:**
   - Good: `DELEGATE accept <ticket>`, then commit only if the user wants commits.
   - Fixable: `DELEGATE fix <ticket> --message "<specific findings, failing output>"`. This
     resumes the same worker session.
   - A second fix failed, or the worker said BLOCKED or NEEDS_CONTEXT: fix the ticket (usually
     context was missing) and `run` again, move up a model, or do it yourself if it is small.
     Never retry unchanged input a third time.
7. **Report** to the user after each ticket in a line or two: what landed, test result, credits used.

## Rules
- Do it inline instead of delegating when it is a few-line change, judgment-heavy work
  (architecture, security, prompt design), or one deterministic command (formatter, codemod).
- Run one worker at a time. Run workers in parallel only when their WRITE SETs do not overlap
  (manifests and lockfiles count as overlapping), and tell the user you are doing so.
- Workers run with all tools auto-approved. The ticket's MUST NOT block is the guardrail, so
  keep it, and check `git status` after every run.
- `DELEGATE status` lists recent and running runs. Per-run flags: `--no-window`, `--model <id>`,
  `--effort <level>`, `--timeout <min>`.
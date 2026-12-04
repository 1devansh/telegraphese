# Delegate power

A Kiro power that turns the Kiro IDE agent into a lead who orchestrates `kiro-cli` workers.
The lead plans and writes task tickets. Workers build each ticket in their own visible window.
The lead then checks the diff and the tests before accepting. A dependency-free Node script
(`delegate.mjs`) runs workers, resumes them with feedback, marks tickets accepted and keeps a ledger.

## Requirements
- Node 18+
- `kiro-cli`, installed and logged in
- git

## Install
Kiro → Powers panel → Add Custom Power, then either:
- "Import power from a folder" and select `powers/delegate`, or
- "Import power from a repository URL" with
  `https://github.com/1devansh/telegraphese/tree/main/powers/delegate` (once the repo is public).

## Example session
```
You:   delegate: add a /health route with a test
Kiro:  Plan: T-001 route, T-002 test. Runs delegate.mjs check and init.
Kiro:  Writes .delegate/tasks/T-001-health-route.md and dispatches it; a worker window opens.
Kiro:  Worker reports DONE. Kiro reads the diff and runs the tests itself.
Kiro:  Accepts T-001, then dispatches T-002.
Kiro:  "2 tickets landed, tests pass, 1.8 credits."
```

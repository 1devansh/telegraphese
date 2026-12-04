# Delegate

You are the lead. You plan, write task tickets and verify results. `kiro-cli` workers write
the code, each in its own visible window. A small Node script runs them and keeps a ledger.

## When to use
The user says delegate, farm out, orchestrate, or asks for work to be split across workers.
Skip it for a few-line change, judgment-heavy work (architecture, security) or one
deterministic command.

## Loop
1. **Plan**: split the goal into tickets (one concern each) and show the plan.
2. **Ticket**: write `.delegate/tasks/T-<nnn>-<slug>.md` from the template.
3. **Dispatch**: run the ticket with `delegate.mjs run`, in the background.
4. **Verify**: read the diff, run the real checks yourself. Do not trust the worker's report.
5. **Accept or fix**: `accept` if good, `fix --message` if fixable, otherwise rewrite the ticket.

Use the `delegate` skill for commands, setup and rules. Use the `tickets` steering file when
writing a ticket.
---
inclusion: always
---

# Product: Telegraphese

Telegraphese resurrects the 1800s telegraph office to cut LLM token costs. It rewrites
prompts in clipped telegraph style, then reads the result back (like the telegraph's paid
"repeated message" service) to prove what survived.

## Principles
- **Honest numbers over headline numbers.** Every saving shown must come from Claude's token
  counter on the user's actual text. Fidelity is labelled "LLM-judged", never a universal accuracy %.
- **Never silently lose meaning.** Any sentence the audit marks RISKY or LOST is restored
  verbatim in plain English.
- **The spooky design does a job.** The look is an extravagant haunted telegraph office (gas-lit
  walnut, brass, aged paper, spectral-cyan current), and every effect still maps to the pipeline:
  telegram blank = input, ticker tape = compressed stream, read-back slip = decoded text, stamped
  receipt = savings, the wire = the pipeline, a travelling pulse = a message in transit. No
  decoration without function.
- **Judges test without logging in.** The demo must work from bundled samples even with no
  API key or after a rate limit.

## Users
Developers paying for long, repeated prompts, and people whose AI coding agent loads large
steering or memory files on every interaction.

## Not building
Accounts, a database, payments, Python compressors (LLMLingua), browser extensions, mobile apps.

## Naming
Never use a real telegraph company's name or logo (for example Western Union). Use original
names such as "Telegraphese Office".

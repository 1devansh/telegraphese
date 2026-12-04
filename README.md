<p align="center"><img src="brand/readme-header.png" alt="Telegraphese: every word costs, send fewer." width="100%"></p>

# Telegraphese

**A telegraph office for your prompts. Pay per word, like 1866, and get every message read back.**

Built for **Kiroween 2026** (Resurrection category).

> Live app: **https://telegraphese.vercel.app** · Demo video: _add YouTube link_

## What it is
In the telegraph era you paid per word, so people wrote `ARRIVING TUESDAY STOP SEND MONEY STOP`.
For a fee, the office would also *repeat the message back* so mistakes were caught before they
did harm.

LLM tokens have the same economics. Telegraphese:

1. **Files** your prompt: plain code splits it into numbered segments (sentences, list items,
   headings; code blocks and front matter stay whole).
2. **Compresses** each segment into telegraph style.
3. **Reads it back** with a second call that never sees the original.
4. **Audits** every segment as SAFE, RISKY or LOST, with the judge's reason.
5. **Restores** anything that isn't SAFE, or isn't actually shorter, in your original words. The
   final text never has more tokens than the original.
6. Prints a **receipt** with real token counts from Claude's own counter
   (`messages.countTokens`) and the dollars saved per call and per 1,000 calls.

Fidelity is labelled "LLM-judged". There is no headline accuracy number, only the result on
your text.

## Running locally
Requires Node 22.12+.

```bash
npm install
cp .env.example .env.local   # add your ANTHROPIC_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # all tests run offline, no key needed
```

Without a key, the app still works: the bundled samples play their recorded runs, and the
page says so.

| Script | What it does |
|---|---|
| `npm test` | Vitest unit tests + fast-check property tests + replay of recorded runs |
| `npm run samples` | Rebuilds `fixtures/samples/*.json` from `fixtures/catalog.json` (no API calls) |
| `npm run record` | Runs the live pipeline on samples without a recording and saves the results (needs a key) |
| `npm run mcp` | Starts the stdio MCP server |
| `npm run verify:steering` | Verifies `.kiro/steering/*.md` and prints SAFE/RISKY/LOST and savings |

## Modes
Off by default. Set `TELEGRAPHESE_LOCAL_MODES=on` (or `true` / `1`) to add an "Operator" toggle to
the telegram blank and an optional `mode` to the MCP `compress` and `verify` tools.

| Mode | Compress | Meaning check | Claude calls |
|---|---|---|---|
| `claude` (default) | Claude | read-back + audit | 3 |
| `free` | trained model, or local rules | offline invariant check | 0 |
| `verified` | trained model, or local rules | invariant check, then Claude read-back + audit | 2 |

When `TELEGRAPHESE_COMPRESSOR_URL` is set, `free` and `verified` compress with the trained
keep/drop model (see [Trained compressor](#trained-compressor)). If it is not set, or the model
service fails or times out, they use the local rules, and the receipt says "Compressor: rules
(model unavailable)". Either way the same invariant check, restore and (in `verified`) Claude
read-back and audit run on the result, so the safety net is the same. The local rules drop filler, politeness and articles outside code, quotes, URLs, paths, emails,
placeholders and numbers, and never touch negations, modals or quantifiers. The invariant check
marks a segment LOST (and keeps your original) if any number, negation, rule word, name, code
span or link went missing. `free` needs no API key: it uses Claude's free token counter when a key
is set and a local estimate (about 4 characters per token) otherwise, and the receipt says which.
On the site, `free` runs have their own limit, `TELEGRAPHESE_FREE_RATE_LIMIT_PER_HOUR` (default
120 per IP per hour), so they never use the paid quota. On the public MCP endpoint they need no
access code but share its rate limit. Bundled samples replay their recordings only in `claude` mode.

Set `TELEGRAPHESE_BROWSER_MODEL` to the trained model's Hugging Face id (for example
`1DevanshBuilds/telegraphese-keepdrop-small`) to run the compressor in the visitor's browser with
transformers.js instead; it applies only when local modes are on and takes precedence over
`TELEGRAPHESE_COMPRESSOR_URL`. The int8 ONNX model (about 65 MB) downloads from the Hub the first
time someone picks `free` or `verified` and is cached after that. A `free` run then happens
entirely in the browser with no request to this server, using estimated token counts; a
`verified` run compresses in the browser and sends the compressed text to the server, which
checks it matches the message before Claude reads it back and audits it. If the model cannot
load (no WebAssembly, a network error or a two-minute timeout), the office says so in one line
and falls back to the server path. The MCP tools run on the server and never use the browser model.

### Trained compressor
A small keep/drop token classifier (DistilBERT, int8 ONNX, about 63 MB) trained on 1,256
Kiro-labeled prompts across 14 domains:
[`1DevanshBuilds/telegraphese-keepdrop-small`](https://huggingface.co/1DevanshBuilds/telegraphese-keepdrop-small).
With `TELEGRAPHESE_BROWSER_MODEL` set, it runs in the visitor's browser through transformers.js:
downloaded once, then cached, and the prompt never leaves the page. It keeps the top 60% of
words by keep probability, always keeps must-never-change items, and the offline rule check
then restores any segment that still lost one. Training data, scripts and the full evaluation
are in [`training/README.md`](training/README.md).

| Method (70 held-out prompts) | Keep F1 | Words kept | Records losing a must-keep item |
|---|---:|---:|---:|
| Labels (target) | 1.000 | 70% | 0 |
| Rules baseline | 0.867 | 90% | 6/70 |
| Small model, keep 60% | 0.901 | 60% | 0/70 |
| Small model, keep 70% | 0.939 | 70% | 0/70 |
| Multilingual BERT (3x larger), keep 60% | 0.900 | 60% | 0/70 |

On the bundled customer-support sample, the browser model saves about 28% of tokens
(rules: about 10%) with every segment rule-checked SAFE.

The same model can also run on a server: `space/` is a small FastAPI app with `POST /compress`,
and `TELEGRAPHESE_COMPRESSOR_URL` points free and verified modes at it, falling back to the
rules if it is unreachable (`TELEGRAPHESE_COMPRESSOR_TIMEOUT_MS`, default 45,000).

## Use it from Kiro (MCP)
The office is also an MCP server. Three tools:
- `samples { id? }`: free and instant, no model call. Lists the bundled samples, or returns one's recorded run.
- `compress { text }`: the final text, followed by the receipt.
- `verify { text }`: every segment's verdict and reason, then the final text and receipt.

### Connect by URL (no install)
The live site serves it over Streamable HTTP at **`https://telegraphese.vercel.app/api/mcp`**.
Live tools need an access code (shared with the hackathon judges); put it on the URL as
`?code=YOUR-CODE`, or send it as `Authorization: Bearer YOUR-CODE` if your client supports headers.
Connecting and the `samples` tool work without it.

```sh
kiro-cli mcp add --name telegraphese --url "https://telegraphese.vercel.app/api/mcp?code=YOUR-CODE" --scope workspace
```

or add it to `.kiro/settings/mcp.json`:

```json
{ "mcpServers": { "telegraphese": { "url": "https://telegraphese.vercel.app/api/mcp?code=YOUR-CODE" } } }
```

Any MCP client that speaks Streamable HTTP can use the same URL. Then ask, for example:
*"Use the telegraphese samples tool, then verify my steering file."* Live calls take about
20–60 s; on the public endpoint they are limited to 5 per hour per address and 6,000 characters.
`TELEGRAPHESE_MCP_ACCESS_CODE` sets the code (unset means open), and `TELEGRAPHESE_MCP_LIVE=off`
turns live tools off (the `samples` tool keeps working).

### Run it locally (stdio)
Add it to `.kiro/settings/mcp.json` (workspace) or `~/.kiro/settings/mcp.json` (user), with
absolute paths to your checkout:

```json
{
  "mcpServers": {
    "telegraphese": {
      "command": "node",
      "args": ["/path/to/telegraphese/node_modules/tsx/dist/cli.mjs", "/path/to/telegraphese/mcp/server.ts"],
      "env": { "ANTHROPIC_API_KEY": "your-key" }
    }
  }
}
```

The server also reads `.env.local` from the repo, so you can leave `env` out if the key is there.

## Kiro hooks in this repo
- **Run tests on save** (`.kiro/hooks/test-on-save.json`): saving a `.ts` file in `lib/` or
  `tests/` runs `npm test`.
- **Verify steering file on save** (`.kiro/hooks/steering-verify.json`): saving
  `.kiro/steering/*.md` runs verify on that file and reports the counts and savings. It only
  reports and never edits the file. Each save makes three model calls when a key is set.

## Delegate power
[`powers/delegate/`](powers/delegate/) is a Kiro power for a lead-and-workers flow: the Kiro agent
plans, writes task tickets and verifies, and `kiro-cli` workers write the code in their own windows.
Install it from the Powers panel: Add Custom Power, then Import power from a folder.

## Deploying (Vercel)
1. Import the GitHub repo in Vercel (framework: Next.js; no extra settings).
2. Add `ANTHROPIC_API_KEY` as an environment variable. Optional: `TELEGRAPHESE_MODEL`,
   `TELEGRAPHESE_MAX_INPUT_CHARS`, `TELEGRAPHESE_RATE_LIMIT_PER_HOUR`, and for the public MCP
   endpoint `TELEGRAPHESE_MCP_ACCESS_CODE`, `TELEGRAPHESE_MCP_LIVE`, `TELEGRAPHESE_MCP_MAX_INPUT_CHARS`,
   `TELEGRAPHESE_MCP_RATE_LIMIT_PER_HOUR`, and for the local compressor modes `TELEGRAPHESE_LOCAL_MODES`,
   `TELEGRAPHESE_FREE_RATE_LIMIT_PER_HOUR`, and for the trained compressor `TELEGRAPHESE_COMPRESSOR_URL`,
   `TELEGRAPHESE_COMPRESSOR_RATE`, `TELEGRAPHESE_COMPRESSOR_TIMEOUT_MS`.
3. Deploy. The API route allows up to 300 s (`maxDuration`) because a run makes three sequential
   model calls.

Limits on the public demo: 12,000 characters per message and 10 live runs per IP per hour.
The rate limit is kept in memory, so on Vercel it applies per server instance (best effort;
there is deliberately no database). The API key stays on the server.

## How it's built
- Next.js App Router + TypeScript (strict) + Tailwind; Anthropic TypeScript SDK.
- `lib/pipeline/`: `compress`, `readBack`, `audit`, `restore` and `receipt` are separate, typed
  functions. `restore` and `receipt` are pure.
- Model calls use structured JSON outputs (`output_config.format`), `effort: "low"` for compress
  and read-back and `"medium"` for the judge, the server-side refusal fallback beta, and
  `stop_reason` checks. No prefill.
- Spec, design and tasks: [`.kiro/specs/telegraphese/`](.kiro/specs/telegraphese/).
- Steering: [`.kiro/steering/`](.kiro/steering/) (product, tech, structure, and `design.md` for UI
  files). Hooks: [`.kiro/hooks/`](.kiro/hooks/) (tests, typecheck, scroll guard, steering verify).
  Custom agent: [`.kiro/agents/design-reviewer.json`](.kiro/agents/design-reviewer.json). MCP:
  [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json) registers the Telegraphese server.

## Prior art
Telegraphese builds on existing work. Its own contribution is the blind read-back, the
per-segment audit and the restore step.
- **Caveman**, a Claude Code skill for terse output, and `caveman-compress` for memory files.
- **Telegraph English**, an arXiv preprint (May 2026) on symbolic prompt rewriting.
- **Telegraphic Semantic Compression**, a blog post with a Python example.
- **LLMLingua / LLMLingua-2** (Microsoft), token-pruning compression.
- MCP compressors: **tersify**, **token-compressor-mcp**, **inference-optimizer**, and
  Atlassian's **mcp-compressor** (for tool descriptions).

"Telegraphese Office" is an invented name; no real telegraph company's name or logo is used.

## License
[MIT](LICENSE)

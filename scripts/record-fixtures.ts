// Records real pipeline runs for the bundled samples (design §8). Needs ANTHROPIC_API_KEY.
//   npm run record                 record samples that have no recorded run
//   npm run record -- support-bot  record one sample (re-records if it exists)
//   npm run record -- --all        re-record every sample
//
// Writes fixtures/samples/<id>.json (shown by the UI when live mode is unavailable) and
// fixtures/recordings/<id>.json (raw model responses replayed by the e2e tests).

import { getConfig } from "../lib/config";
import { AnthropicProvider } from "../lib/llm";
import { PipelineError, runPipeline } from "../lib/pipeline/run";
import { priceFor } from "../lib/pricing";
import { RecordingProvider, type Recording } from "../lib/recording";
import type { SampleFixture } from "../lib/types";
import { loadEnv } from "./env";
import { catalog, recordingPath, samplePath, syncSample, writeJson } from "./samples";

async function main() {
  loadEnv();
  const config = getConfig();
  if (!config.hasApiKey) {
    console.error("ANTHROPIC_API_KEY is not set (add it to .env.local). Nothing recorded.");
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const named = args.filter((a) => !a.startsWith("--"));
  const unknown = named.filter((n) => !catalog.some((c) => c.id === n));
  if (unknown.length) {
    console.error(`Unknown sample id(s): ${unknown.join(", ")}`);
    process.exit(1);
  }

  let failures = 0;
  for (const entry of catalog) {
    const { fixture } = syncSample(entry);
    const wanted = named.length ? named.includes(entry.id) : all || !fixture.recorded;
    if (!wanted) {
      console.log(`${entry.id.padEnd(16)} skipped (already recorded)`);
      continue;
    }

    const recorder = new RecordingProvider(new AnthropicProvider(config.model));
    const started = Date.now();
    process.stdout.write(`${entry.id.padEnd(16)} recording\u2026 `);
    try {
      const result = await runPipeline(fixture.text, { llm: recorder, model: config.model, price: priceFor(config.model) });
      const recorded: SampleFixture = {
        ...fixture,
        recorded: { at: new Date().toISOString(), model: config.model, result },
      };
      const recording: Recording = {
        synthetic: false,
        model: config.model,
        text: fixture.text,
        responses: recorder.responses,
        tokens: recorder.tokens,
      };
      writeJson(samplePath(entry.id), recorded);
      writeJson(recordingPath(entry.id), recording);
      const r = result.receipt;
      console.log(
        `${((Date.now() - started) / 1000).toFixed(0)}s  ${r.tokens.original} -> ${r.tokens.final} tok (${r.percentSaved}%)  ` +
          `SAFE ${r.counts.SAFE} RISKY ${r.counts.RISKY} LOST ${r.counts.LOST}`,
      );
    } catch (err) {
      failures++;
      console.log(`failed: ${err instanceof PipelineError ? err.message : String(err)}`);
    }
  }
  process.exit(failures ? 1 : 0);
}

void main();

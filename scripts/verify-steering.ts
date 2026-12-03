// Verifies Kiro steering files and prints SAFE / RISKY / LOST counts and savings (R8).
// Report only: never writes to the files.
//   npm run verify:steering                         all .kiro/steering/*.md
//   npm run verify:steering -- .kiro/steering/tech.md
// As a Kiro hook it reads the saved file's path from the hook's JSON on stdin.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { getConfig } from "../lib/config";
import { AnthropicProvider } from "../lib/llm";
import { PipelineError, runPipeline } from "../lib/pipeline/run";
import { priceFor } from "../lib/pricing";
import { verifyReport } from "../lib/report";
import { loadEnv } from "./env";
import { ROOT } from "./samples";

const STEERING = /(^|[\\/])\.kiro[\\/]steering[\\/][^\\/]+\.md$/;

/** Reads stdin if it is piped (hook mode); gives up after a short wait. */
function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve) => {
    let data = "";
    const done = () => resolve(data);
    setTimeout(done, 1500);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (data += d));
    process.stdin.on("end", done);
    process.stdin.on("error", done);
  });
}

/** Finds steering-file paths anywhere in the hook payload. */
function pathsFromPayload(raw: string): string[] {
  try {
    const found: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string" && STEERING.test(v)) found.push(v);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(JSON.parse(raw));
    return [...new Set(found)];
  } catch {
    return [];
  }
}

async function main() {
  loadEnv();
  const config = getConfig();
  const args = process.argv.slice(2);
  let files = args.length ? args : pathsFromPayload(await readStdin());
  if (files.length === 0) {
    const dir = join(ROOT, ".kiro", "steering");
    files = readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => join(dir, f));
  }

  if (!config.hasApiKey) {
    console.log(`Telegraphese verify skipped: no ANTHROPIC_API_KEY (set it in .env.local). Files: ${files.map((f) => relative(ROOT, resolve(f))).join(", ")}`);
    return;
  }

  for (const f of files) {
    const abs = resolve(f);
    const shown = relative(ROOT, abs);
    const text = readFileSync(abs, "utf8");
    if (text.length > config.maxInputChars) {
      console.log(`Telegraphese verify: ${shown} skipped (${text.length} chars is over the ${config.maxInputChars} limit).`);
      continue;
    }
    try {
      const result = await runPipeline(text, { llm: new AnthropicProvider(config.model), model: config.model, price: priceFor(config.model) });
      console.log(verifyReport(shown, result));
    } catch (err) {
      console.log(`Telegraphese verify: ${shown} failed: ${err instanceof PipelineError ? err.message : String(err)}`);
    }
  }
}

void main();

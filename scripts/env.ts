// Loads .env.local / .env for tsx scripts (Next.js does this itself for the app).
// A variable that is unset or empty takes the file's value: some hosts (editors starting an MCP
// server, for example) pass ANTHROPIC_API_KEY="" to child processes, which would otherwise hide
// the key in .env.local. .env.local wins over .env.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { ROOT } from "./samples";

export function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const p = join(ROOT, name);
    if (!existsSync(p)) continue;
    for (const [key, value] of Object.entries(parseEnv(readFileSync(p, "utf8")))) {
      if (!process.env[key]) process.env[key] = value;
    }
  }
}

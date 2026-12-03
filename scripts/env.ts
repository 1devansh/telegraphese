// Loads .env.local / .env for tsx scripts (Next.js does this itself for the app).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./samples";

export function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const p = join(ROOT, name);
    if (existsSync(p)) process.loadEnvFile(p);
  }
}

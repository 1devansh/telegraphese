// Shared helpers for sample fixtures. Run with tsx; Node only.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SampleFixture } from "../lib/types";

export const ROOT = join(import.meta.dirname, "..");
export type CatalogEntry = { id: string; title: string; description: string; source: string };

export const catalog: CatalogEntry[] = JSON.parse(readFileSync(join(ROOT, "fixtures/catalog.json"), "utf8"));

export const samplePath = (id: string) => join(ROOT, "fixtures/samples", `${id}.json`);
export const recordingPath = (id: string) => join(ROOT, "fixtures/recordings", `${id}.json`);

/** Source text with line endings normalised so fixtures are identical on every OS. */
export function sourceText(entry: CatalogEntry): string {
  return readFileSync(join(ROOT, entry.source), "utf8").replace(/\r\n/g, "\n");
}

export function readSample(id: string): SampleFixture | null {
  const p = samplePath(id);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as SampleFixture) : null;
}

export function writeJson(path: string, data: unknown) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

/** Writes the sample JSON. Keeps an existing recorded run only if the text is unchanged. */
export function syncSample(entry: CatalogEntry): { fixture: SampleFixture; stale: boolean } {
  const text = sourceText(entry);
  const old = readSample(entry.id);
  const stale = !!old?.recorded && old.text !== text;
  const fixture: SampleFixture = {
    id: entry.id,
    title: entry.title,
    description: entry.description,
    text,
    recorded: old && old.text === text ? old.recorded : null,
  };
  writeJson(samplePath(entry.id), fixture);
  return { fixture, stale };
}

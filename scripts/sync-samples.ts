// Builds fixtures/samples/<id>.json from fixtures/catalog.json. No API calls.
//   npm run samples

import { catalog, syncSample } from "./samples";

for (const entry of catalog) {
  const { fixture, stale } = syncSample(entry);
  const state = fixture.recorded ? `recorded ${fixture.recorded.at}` : stale ? "text changed: needs re-recording" : "not recorded yet";
  console.log(`${entry.id.padEnd(16)} ${String(fixture.text.length).padStart(5)} chars  ${state}`);
}

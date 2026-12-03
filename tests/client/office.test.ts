import { describe, expect, it } from "vitest";
import { initialOffice, officeReducer, progressOf, type OfficeState } from "../../lib/client/officeReducer";
import { readNdjson } from "../../lib/client/readNdjson";
import { replayEvents } from "../../lib/client/replayFixture";
import { runPipeline } from "../../lib/pipeline/run";
import type { PipelineEvent } from "../../lib/types";
import mini from "../fixtures/mini-recording.json";
import { ReplayProvider, type Recording } from "../helpers/replayProvider";

async function liveEvents() {
  const events: PipelineEvent[] = [];
  const rec = mini as Recording;
  await runPipeline(rec.text, { llm: new ReplayProvider(rec), model: rec.model, price: null }, (e) => events.push(e));
  return events;
}

const fold = (start: OfficeState, events: PipelineEvent[]) =>
  events.reduce((s, event) => officeReducer(s, { type: "event", runId: s.runId, event }), start);

describe("office reducer", () => {
  it("replaying a stored result gives the same state as the live run", async () => {
    const live = await liveEvents();
    const result = (live.at(-1) as Extract<PipelineEvent, { type: "result" }>).result;
    expect(replayEvents(result)).toEqual(live);

    const liveState = fold(officeReducer(initialOffice, { type: "startLive", runId: 1 }), live);
    expect(liveState.status).toBe("done");
    expect(progressOf(liveState)).toBe("done");
    const fixtureState = fold(
      officeReducer(initialOffice, { type: "startFixture", runId: 1, reason: "no_key", at: "2026-12-03", model: "m" }),
      replayEvents(result),
    );
    expect({ ...fixtureState, mode: "live", fixture: undefined }).toEqual({ ...liveState, fixture: undefined });
  });

  it("ignores events from a stale run and records errors", () => {
    const s1 = officeReducer(initialOffice, { type: "startLive", runId: 1 });
    const s2 = officeReducer(s1, { type: "startLive", runId: 2 });
    const stale = officeReducer(s2, { type: "event", runId: s1.runId, event: { type: "compress", compressed: [] } });
    expect(stale).toBe(s2);
    const err = officeReducer(s2, {
      type: "event",
      runId: s2.runId,
      event: { type: "error", stage: "compress", code: "refusal", message: "No." },
    });
    expect(err).toMatchObject({ status: "error", error: { message: "No.", suggestSample: true } });
    expect(progressOf(err)).toBe("error");
  });
});

describe("readNdjson", () => {
  it("parses lines split across chunks", async () => {
    const chunks = ['{"type":"compre', 'ss","compressed":[]}\n{"type":"audit",', '"verdicts":[]}'];
    const body = new ReadableStream({
      start(c) {
        for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
        c.close();
      },
    });
    const out: PipelineEvent[] = [];
    for await (const e of readNdjson(new Response(body))) out.push(e);
    expect(out).toEqual([
      { type: "compress", compressed: [] },
      { type: "audit", verdicts: [] },
    ]);
  });
});

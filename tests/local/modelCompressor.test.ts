import { describe, expect, it } from "vitest";
import {
  chunkSegments,
  compressWithModel,
  MAX_CHARS_PER_REQUEST,
  MAX_SEGMENTS_PER_REQUEST,
  ModelCompressorError,
} from "../../lib/local/modelCompressor";
import type { Segment } from "../../lib/types";

const URL_BASE = "https://compressor.test";
const MODEL_ID = "1DevanshBuilds/telegraphese-keepdrop";

const seg = (id: number, text: string, kind: Segment["kind"] = "sentence"): Segment => ({ id, text, kind, prefix: id === 1 ? "" : " " });

type Call = { url: string; body: { segments: { id: number; text: string }[]; rate: number } };

/** A fake service that halves each segment's words and records every request. */
function fakeService(transform: (s: { id: number; text: string }) => unknown = (s) => ({ id: s.id, compressed: s.text.split(" ").slice(0, 1).join(" "), kept: 1, total: 2 })) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Call["body"];
    calls.push({ url: String(url), body });
    return new Response(JSON.stringify({ model: MODEL_ID, rate: body.rate, segments: body.segments.map(transform).filter(Boolean) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe("chunkSegments", () => {
  it("keeps every chunk under the segment and character limits", () => {
    const many = Array.from({ length: 450 }, (_, i) => ({ id: i + 1, text: "word" }));
    const bySegments = chunkSegments(many);
    expect(bySegments.map((c) => c.length)).toEqual([MAX_SEGMENTS_PER_REQUEST, MAX_SEGMENTS_PER_REQUEST, 50]);

    const long = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, text: "x".repeat(9_000) }));
    const byChars = chunkSegments(long);
    expect(byChars.map((c) => c.length)).toEqual([2, 2, 1]);
    for (const c of byChars) expect(c.reduce((n, s) => n + s.text.length, 0)).toBeLessThanOrEqual(MAX_CHARS_PER_REQUEST);
    expect(byChars.flat().map((s) => s.id)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("compressWithModel", () => {
  it("sends only non-verbatim segments, in chunks, with the rate", async () => {
    const { calls, fetchImpl } = fakeService();
    const segments = [...Array.from({ length: 250 }, (_, i) => seg(i + 1, `keep drop${i}`)), seg(251, "```\ncode()\n```", "verbatim")];
    const out = await compressWithModel(URL_BASE, segments, { rate: 0.6, timeoutMs: 1000, fetchImpl });

    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.url === `${URL_BASE}/compress` && c.body.rate === 0.6)).toBe(true);
    expect(calls.map((c) => c.body.segments.length)).toEqual([200, 50]);
    expect(calls.flatMap((c) => c.body.segments.map((s) => s.id))).not.toContain(251);
    expect(out.model).toBe(MODEL_ID);
    expect(out.compressed.get(1)).toBe("keep");
    expect(out.compressed.get(251)).toBe("```\ncode()\n```");
  });

  it("keeps the original text for segments missing from the response", async () => {
    const { fetchImpl } = fakeService((s) => (s.id === 2 ? null : { id: s.id, compressed: "short" }));
    const out = await compressWithModel(URL_BASE, [seg(1, "one two"), seg(2, "three four")], { rate: 0.6, timeoutMs: 1000, fetchImpl });
    expect(out.compressed.get(1)).toBe("short");
    expect(out.compressed.get(2)).toBe("three four");
  });

  it("throws a timeout error when the service does not answer in time", async () => {
    const fetchImpl = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as typeof fetch;
    const err = await compressWithModel(URL_BASE, [seg(1, "a b")], { rate: 0.6, timeoutMs: 20, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(ModelCompressorError);
    expect(err.kind).toBe("timeout");
  });

  it("throws on a bad response shape", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ model: MODEL_ID, segments: [{ id: "1" }] }), { status: 200 })) as typeof fetch;
    const err = await compressWithModel(URL_BASE, [seg(1, "a b")], { rate: 0.6, timeoutMs: 1000, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(ModelCompressorError);
    expect(err.kind).toBe("bad_shape");

    const notJson = (async () => new Response("<html>", { status: 200 })) as typeof fetch;
    const err2 = await compressWithModel(URL_BASE, [seg(1, "a b")], { rate: 0.6, timeoutMs: 1000, fetchImpl: notJson }).catch((e) => e);
    expect(err2.kind).toBe("bad_shape");
  });

  it("throws on non-2xx and network failures", async () => {
    const tooBig = (async () => new Response(JSON.stringify({ error: "too many segments" }), { status: 413 })) as typeof fetch;
    const err = await compressWithModel(URL_BASE, [seg(1, "a b")], { rate: 0.6, timeoutMs: 1000, fetchImpl: tooBig }).catch((e) => e);
    expect(err).toMatchObject({ kind: "http", message: "HTTP 413" });

    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const err2 = await compressWithModel(URL_BASE, [seg(1, "a b")], { rate: 0.6, timeoutMs: 1000, fetchImpl: down }).catch((e) => e);
    expect(err2).toMatchObject({ kind: "network" });
  });

  it("makes no request when every segment is verbatim", async () => {
    const { calls, fetchImpl } = fakeService();
    const out = await compressWithModel(URL_BASE, [seg(1, "```x```", "verbatim")], { rate: 0.6, timeoutMs: 1000, fetchImpl });
    expect(calls).toHaveLength(0);
    expect(out.compressed.get(1)).toBe("```x```");
  });
});

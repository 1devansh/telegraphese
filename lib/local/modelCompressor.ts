// HTTP client for the trained keep/drop compressor service. Server-only: it calls an external
// URL from configuration, so never import it from client components.

import type { Segment } from "../types";

/** The service rejects requests above these sizes (413). */
export const MAX_SEGMENTS_PER_REQUEST = 200;
export const MAX_CHARS_PER_REQUEST = 20_000;

export type ModelCompressorErrorKind = "network" | "timeout" | "http" | "bad_shape";

export class ModelCompressorError extends Error {
  constructor(
    public readonly kind: ModelCompressorErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ModelCompressorError";
  }
}

export type ModelCompressorOptions = {
  rate: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
};

export type ModelCompression = { compressed: Map<number, string>; model: string };

/** Signature of a model compressor, so tests can inject one. */
export type ModelCompressorFn = (segments: Segment[]) => Promise<ModelCompression>;

type Item = { id: number; text: string };

/** Groups items so each request stays under both service limits. An oversized single item goes alone. */
export function chunkSegments(items: Item[], maxSegments = MAX_SEGMENTS_PER_REQUEST, maxChars = MAX_CHARS_PER_REQUEST): Item[][] {
  const chunks: Item[][] = [];
  let current: Item[] = [];
  let chars = 0;
  for (const item of items) {
    const len = item.text.length;
    if (current.length > 0 && (current.length >= maxSegments || chars + len > maxChars)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += len;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

type ResponseSegment = { id: number; compressed: string };

function parseResponse(body: unknown): { model: string; segments: ResponseSegment[] } {
  const b = body as { model?: unknown; segments?: unknown } | null;
  if (!b || typeof b !== "object" || typeof b.model !== "string" || !Array.isArray(b.segments)) {
    throw new ModelCompressorError("bad_shape", "response is missing model or segments");
  }
  const segments = b.segments.map((s: unknown) => {
    const seg = s as { id?: unknown; compressed?: unknown } | null;
    if (!seg || typeof seg !== "object" || typeof seg.id !== "number" || typeof seg.compressed !== "string") {
      throw new ModelCompressorError("bad_shape", "a segment is missing id or compressed text");
    }
    return { id: seg.id, compressed: seg.compressed };
  });
  return { model: b.model, segments };
}

async function postChunk(url: string, chunk: Item[], opts: ModelCompressorOptions): Promise<{ model: string; segments: ResponseSegment[] }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetchImpl(`${url}/compress`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ segments: chunk, rate: opts.rate }),
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) throw new ModelCompressorError("timeout", `no reply within ${opts.timeoutMs} ms`);
      throw new ModelCompressorError("network", err instanceof Error ? err.message : "request failed");
    }
    if (!res.ok) throw new ModelCompressorError("http", `HTTP ${res.status}`);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      if (controller.signal.aborted) throw new ModelCompressorError("timeout", `no reply within ${opts.timeoutMs} ms`);
      throw new ModelCompressorError("bad_shape", "response is not JSON");
    }
    return parseResponse(body);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Compresses every non-verbatim segment with the trained model. Verbatim segments, and any
 * segment the response leaves out, keep their original text.
 */
export async function compressWithModel(url: string, segments: Segment[], opts: ModelCompressorOptions): Promise<ModelCompression> {
  const compressed = new Map(segments.map((s) => [s.id, s.text]));
  const items = segments.filter((s) => s.kind !== "verbatim").map((s) => ({ id: s.id, text: s.text }));
  const wanted = new Set(items.map((i) => i.id));
  let model = "";
  for (const chunk of chunkSegments(items)) {
    const reply = await postChunk(url, chunk, opts);
    model ||= reply.model;
    for (const s of reply.segments) if (wanted.has(s.id)) compressed.set(s.id, s.compressed);
  }
  return { compressed, model };
}

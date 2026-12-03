import type { JsonRequest, LlmProvider } from "../../lib/llm";

type Handler = (req: JsonRequest, input: unknown) => unknown | Promise<unknown>;

/**
 * Scripted provider for tests. Each stage gets a handler (or a queue of handlers, one per
 * call). Every request is recorded. Token counts default to a deterministic stub.
 */
export class FakeProvider implements LlmProvider {
  readonly requests: JsonRequest[] = [];
  readonly counted: string[] = [];
  private readonly queues: Partial<Record<JsonRequest["stage"], Handler[]>>;

  constructor(
    handlers: Partial<Record<JsonRequest["stage"], Handler | Handler[]>>,
    private readonly count: (t: string) => number = (t) => Math.max(1, Math.ceil(t.length / 4)),
  ) {
    this.queues = Object.fromEntries(Object.entries(handlers).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  }

  async json(req: JsonRequest): Promise<unknown> {
    this.requests.push(req);
    const q = this.queues[req.stage];
    if (!q || q.length === 0) throw new Error(`FakeProvider: no handler for ${req.stage}`);
    const handler = q.length > 1 ? q.shift()! : q[0];
    return handler(req, JSON.parse(req.user));
  }

  async countTokens(text: string): Promise<number> {
    this.counted.push(text);
    return this.count(text);
  }
}

/** Handlers that echo input in a predictable way. */
export const echo = {
  compress: (_: JsonRequest, input: unknown) => ({
    segments: (input as { id: number; text: string }[]).map((s) => ({ id: s.id, compressed: s.text.toUpperCase().slice(0, Math.ceil(s.text.length / 2)) })),
  }),
  readBack: (_: JsonRequest, input: unknown) => ({
    segments: (input as { id: number; text: string }[]).map((s) => ({ id: s.id, decoded: s.text.toLowerCase() })),
  }),
  audit: (_: JsonRequest, input: unknown) => ({
    verdicts: (input as { id: number }[]).map((s) => ({ id: s.id, label: "SAFE", reason: "All facts and constraints kept." })),
  }),
};

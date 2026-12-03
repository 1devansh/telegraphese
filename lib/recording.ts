// Recording format for fixtures/recordings/<id>.json (design §8). No fs here.

import type { JsonRequest, LlmProvider } from "./llm";

export type Recording = {
  /** true for hand-built test recordings; false for real runs made by `npm run record`. */
  synthetic: boolean;
  model: string;
  text: string;
  /** Model JSON responses per stage, in call order. */
  responses: Partial<Record<JsonRequest["stage"], unknown[]>>;
  /** Exact counts from countTokens, keyed by text. Synthetic recordings may omit it. */
  tokens?: Record<string, number>;
};

/** Wraps a real provider and keeps every response so the run can be replayed offline. */
export class RecordingProvider implements LlmProvider {
  readonly responses: Recording["responses"] = {};
  readonly tokens: Record<string, number> = {};

  constructor(private readonly inner: LlmProvider) {}

  async json(req: JsonRequest): Promise<unknown> {
    const out = await this.inner.json(req);
    (this.responses[req.stage] ??= []).push(out);
    return out;
  }

  async countTokens(text: string): Promise<number> {
    const n = await this.inner.countTokens(text);
    this.tokens[text] = n;
    return n;
  }
}

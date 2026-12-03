import type { JsonRequest, LlmProvider } from "../../lib/llm";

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

/** Replays recorded model responses. No network. */
export class ReplayProvider implements LlmProvider {
  readonly requests: JsonRequest[] = [];
  private readonly cursor: Record<string, number> = {};

  constructor(private readonly rec: Recording) {}

  async json(req: JsonRequest): Promise<unknown> {
    this.requests.push(req);
    const list = this.rec.responses[req.stage] ?? [];
    const i = this.cursor[req.stage] ?? 0;
    this.cursor[req.stage] = i + 1;
    if (i >= list.length) throw new Error(`ReplayProvider: no recorded ${req.stage} response #${i + 1}`);
    return list[i];
  }

  async countTokens(text: string): Promise<number> {
    const n = this.rec.tokens?.[text];
    if (n !== undefined) return n;
    if (this.rec.synthetic) return Math.max(1, Math.ceil(text.length / 4));
    throw new Error(`ReplayProvider: no recorded token count for ${JSON.stringify(text.slice(0, 40))}`);
  }
}

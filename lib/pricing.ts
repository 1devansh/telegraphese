import type { ModelPrice } from "./types";

/** USD per 1M tokens. Update when Anthropic prices change. Checked Nov 2026. */
export const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
};

export function priceFor(model: string): ModelPrice | null {
  return PRICES[model] ?? null;
}
